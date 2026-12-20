import type { Organization, OrganizationMember, User } from '@prisma/client';
import type { Request, RequestHandler } from 'express';
import type { Permission } from '@work/shared';
import { ORG_SUSPENDED_CODE, ORG_SUSPENDED_MESSAGE, can } from '@work/shared';
import { AppError } from '../lib/errors';
import { findMembership } from '../modules/organizations/organizations.repository';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Everything a service needs to act inside one organization on behalf of one person. */
export type OrgContext = {
  user: User;
  organization: Organization;
  membership: OrganizationMember;
};

export const orgContext = (req: Request): OrgContext => ({
  user: req.auth!.user,
  organization: req.org!.organization,
  membership: req.org!.membership,
});

/** What an owner may still do in a suspended workspace. `req.path` is relative to /organizations/:orgId. */
const allowedWhileSuspended = (req: Request, role: string) =>
  role === 'owner' &&
  (req.path === '/data-exports' ||
    req.path.startsWith('/data-exports/') ||
    (req.method === 'GET' && req.path === '/'));

/**
 * Tenant gate. Runs after requireAuth on every /organizations/:orgId route.
 * A stranger gets the same 404 as a workspace that does not exist, so ids reveal nothing.
 */
export const requireOrgMember: RequestHandler = async (req, _res, next) => {
  const orgId = String(req.params.orgId);
  const notFound = () => new AppError(404, 'ORGANIZATION_NOT_FOUND', 'Workspace not found');
  if (!UUID.test(orgId)) throw notFound();

  const found = await findMembership(orgId, req.auth!.user.id);
  if (!found) throw notFound();

  const { organization, ...membership } = found;

  // Platform admin: THE suspension check, the only one the API needs. A suspended workspace answers
  // 403 ORG_SUSPENDED to its members, for every route below. The owner still gets the workspace
  // record (to read the notice) and the workspace data export (to take their data out); nothing else.
  if (organization.suspendedAt && !allowedWhileSuspended(req, membership.role)) {
    throw new AppError(403, ORG_SUSPENDED_CODE, ORG_SUSPENDED_MESSAGE);
  }

  req.org = { organization, membership };
  next();
};

export const requirePermission =
  (permission: Permission): RequestHandler =>
  (req, _res, next) => {
    if (!can(req.org!.membership.role, permission)) {
      return next(new AppError(403, 'FORBIDDEN', 'You do not have permission to do this'));
    }
    next();
  };
