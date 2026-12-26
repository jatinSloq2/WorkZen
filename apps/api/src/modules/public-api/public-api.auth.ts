import type { Request, RequestHandler } from 'express';
import { ORG_SUSPENDED_CODE, ORG_SUSPENDED_MESSAGE, can, type Permission } from '@work/shared';
import { AppError } from '../../lib/errors';
import { logger } from '../../lib/logger';
import { prisma } from '../../lib/prisma';
import { requestSource } from '../../lib/request-source';
import type { OrgContext } from '../../middleware/organization';
import { READ_SCOPES, type ApiScope } from '../api-keys/api-keys.schemas';
import { getSettings, hashKey, readScopes } from '../api-keys/api-keys.service';
import { canManageIntegrations } from '../integrations/integrations.permissions';

export type ApiCaller = {
  ctx: OrgContext;
  keyId: string;
  prefix: string;
  scopes: ApiScope[];
  projectId: string | null;
};

const callers = new WeakMap<Request, ApiCaller>();
export const caller = (req: Request) => callers.get(req)!;

const unauthorized = () => new AppError(401, 'INVALID_API_KEY', 'Missing, unknown, expired or revoked API key');

/** A key in a URL ends up in logs and browser history, so it is refused even if it is valid. */
export const refuseKeysInQuery: RequestHandler = (req, _res, next) => {
  const names = ['api_key', 'apikey', 'access_token', 'key', 'token'];
  const inUrl = req.originalUrl.includes('wh_live_') || names.some((n) => n in req.query);
  next(
    inUrl
      ? new AppError(400, 'KEY_IN_QUERY', 'Send the key in the Authorization header, never in the URL')
      : undefined,
  );
};

/**
 * Turns `Authorization: Bearer wh_live_...` into the creator's own OrgContext, so every service
 * applies exactly that person's permissions, as they are today. Cookies are ignored.
 */
export const authenticateApiKey: RequestHandler = async (req, res, next) => {
  const match = /^Bearer (wh_live_[\w-]{43})$/.exec(req.get('authorization') ?? '');
  if (!match) throw unauthorized();

  const key = await prisma.apiKey.findUnique({
    where: { keyHash: hashKey(match[1]!) },
    include: { createdBy: { include: { user: true, organization: true } } },
  });
  const now = new Date();
  if (!key || key.revokedAt || (key.expiresAt && key.expiresAt <= now) || !key.createdBy) throw unauthorized();
  const { user, organization, ...membership } = key.createdBy;
  if (organization.id !== key.organizationId) throw unauthorized();
  if (organization.suspendedAt) throw new AppError(403, ORG_SUSPENDED_CODE, ORG_SUSPENDED_MESSAGE);

  const settings = await getSettings(organization.id);
  if (!settings.enabled) throw new AppError(403, 'API_DISABLED', 'The API is turned off for this workspace');
  const manages = canManageIntegrations(membership.role);
  if (!manages && !settings.personalKeys) {
    throw new AppError(403, 'API_DISABLED', 'Personal API keys are turned off for this workspace');
  }
  const scopes = readScopes(key.scopes).filter((s) => manages || READ_SCOPES.includes(s));

  if (!key.lastUsedAt || now.getTime() - key.lastUsedAt.getTime() > 60_000) {
    await prisma.apiKey.updateMany({ where: { id: key.id }, data: { lastUsedAt: now } });
  }

  callers.set(req, {
    ctx: { user, organization, membership },
    keyId: key.id,
    prefix: key.prefix,
    scopes,
    projectId: key.projectId,
  });
  // Path, status and prefix only: never a query string or a body.
  const path = req.path;
  res.on('finish', () =>
    logger.info({ apiKey: key.prefix, method: req.method, path, status: res.statusCode }, 'API request'),
  );
  requestSource.run({ via: 'api', apiKey: key.prefix }, () => next());
};

/** The key needs the scope, and its creator's role needs the permission the web route asks for. */
export const need =
  (scope: ApiScope, permission: Permission): RequestHandler =>
  (req, _res, next) => {
    const who = caller(req);
    if (!who.scopes.includes(scope)) {
      return next(new AppError(403, 'MISSING_SCOPE', `This key does not have the ${scope} scope`));
    }
    if (!can(who.ctx.membership.role, permission)) {
      return next(new AppError(403, 'FORBIDDEN', 'You do not have permission to do this'));
    }
    next();
  };
