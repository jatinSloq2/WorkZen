import { can, type Role } from '@work/shared';
import type { RequestHandler } from 'express';
import { AppError } from '../../lib/errors';

/**
 * `integrations.manage`: owners and admins, everywhere. The project manager's narrower right
 * (GitHub repositories and email-in addresses of their own project) arrives with those phases.
 */
export const canManageIntegrations = (role: Role): boolean => can(role, 'integrations.manage');

export const forbidden = () => new AppError(403, 'FORBIDDEN', 'You do not have permission to do this');

export const requireIntegrationsManage: RequestHandler = (req, _res, next) =>
  next(canManageIntegrations(req.org!.membership.role) ? undefined : forbidden());
