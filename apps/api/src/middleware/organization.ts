import type { Organization, OrganizationMember, User } from '@prisma/client';
import type { Request, RequestHandler } from 'express';
import type { Permission } from '@work/shared';
import { can } from '@work/shared';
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
