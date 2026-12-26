import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { AppError, fieldError } from '../../lib/errors';
import { prisma } from '../../lib/prisma';
import type { OrgContext } from '../../middleware/organization';
import * as audit from '../audit/audit.service';
import { canManageIntegrations, forbidden } from '../integrations/integrations.permissions';
import { visibleProjects } from '../projects/projects.repository';
import { READ_SCOPES, type ApiScope, type ApiSettingsInput, type CreateApiKeyInput } from './api-keys.schemas';

const MAX_LIVE_KEYS = 25;

export const hashKey = (key: string) => createHash('sha256').update(key).digest('hex');

export const readScopes = (value: unknown): ApiScope[] =>
  (typeof value === 'string' ? JSON.parse(value) : value) as ApiScope[];

export async function getSettings(organizationId: string) {
  const row = await prisma.apiSettings.findUnique({ where: { organizationId } });
  return { enabled: row?.enabled ?? false, personalKeys: row?.personalKeys ?? false };
}

export async function saveSettings(ctx: OrgContext, input: ApiSettingsInput) {
  if (!canManageIntegrations(ctx.membership.role)) throw forbidden();
  const organizationId = ctx.organization.id;
  const before = await getSettings(organizationId);
  if (before.enabled === input.enabled && before.personalKeys === input.personalKeys) return before;
  await prisma.$transaction(async (tx) => {
    await tx.apiSettings.upsert({
      where: { organizationId },
      create: { organizationId, ...input },
      update: input,
    });
    await audit.record(tx, {
      organizationId,
      actorId: ctx.user.id,
      action: 'api.settings_changed',
      resourceType: 'api_key',
      metadata: { from: before, to: input },
    });
  });
  return input;
}

const include = {
  createdBy: { select: { id: true, user: { select: { name: true } } } },
  project: { select: { id: true, key: true, name: true } },
} satisfies Prisma.ApiKeyInclude;

type Row = Prisma.ApiKeyGetPayload<{ include: typeof include }>;

/** Never includes the hash. */
const toDto = (row: Row) => ({
  id: row.id,
  name: row.name,
  prefix: row.prefix,
  scopes: readScopes(row.scopes),
  project: row.project,
  createdBy: row.createdBy ? { id: row.createdBy.id, name: row.createdBy.user.name } : null,
  expiresAt: row.expiresAt?.toISOString() ?? null,
  lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
  revokedAt: row.revokedAt?.toISOString() ?? null,
  createdAt: row.createdAt.toISOString(),
});

/** Owners and admins see every key, everyone else their own. */
export async function list(ctx: OrgContext) {
  const rows = await prisma.apiKey.findMany({
    where: {
      organizationId: ctx.organization.id,
      ...(canManageIntegrations(ctx.membership.role) ? {} : { createdById: ctx.membership.id }),
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
    include,
  });
  return rows.map(toDto);
}

/** The full key is in the answer of this call and nowhere else, ever. */
export async function create(ctx: OrgContext, input: CreateApiKeyInput) {
  const organizationId = ctx.organization.id;
  const { id: memberId, role } = ctx.membership;
  const settings = await getSettings(organizationId);
  if (!settings.enabled) throw new AppError(409, 'API_DISABLED', 'Turn the API on first');
  if (!canManageIntegrations(role)) {
    if (!settings.personalKeys) throw forbidden();
    if (input.scopes.some((s) => !READ_SCOPES.includes(s))) {
      throw fieldError(403, 'SCOPE_NOT_ALLOWED', 'scopes', 'Personal keys can only read');
    }
  }
  if (input.projectId) {
    const project = await prisma.project.findFirst({
      where: { AND: [{ id: input.projectId, organizationId }, visibleProjects(role, memberId)] },
      select: { id: true },
    });
    if (!project) throw fieldError(422, 'VALIDATION_FAILED', 'projectId', 'Choose a project');
  }
  const live = await prisma.apiKey.count({ where: { organizationId, createdById: memberId, revokedAt: null } });
  if (live >= MAX_LIVE_KEYS) {
    throw new AppError(409, 'TOO_MANY_KEYS', `Revoke a key first. You can have ${MAX_LIVE_KEYS}`);
  }

  const key = `wh_live_${randomBytes(32).toString('base64url')}`;
  const id = randomUUID();
  const row = await prisma.$transaction(async (tx) => {
    const created = await tx.apiKey.create({
      data: {
        id,
        organizationId,
        createdById: memberId,
        name: input.name,
        prefix: key.slice(0, 14),
        keyHash: hashKey(key),
        scopes: input.scopes,
        projectId: input.projectId ?? null,
        expiresAt: input.expiresAt ? new Date(input.expiresAt) : null,
      },
      include,
    });
    await audit.record(tx, {
      organizationId,
      actorId: ctx.user.id,
      action: 'api_key.created',
      resourceType: 'api_key',
      resourceId: id,
      metadata: { name: input.name, prefix: created.prefix, scopes: input.scopes, projectId: input.projectId ?? null },
    });
    return created;
  });
  return { apiKey: toDto(row), key };
}

export async function revoke(ctx: OrgContext, id: string) {
  const organizationId = ctx.organization.id;
  await prisma.$transaction(async (tx) => {
    const row = await tx.apiKey.findFirst({ where: { id, organizationId } });
    // Someone else's key looks like no key at all to a person who may not manage it.
    if (!row || (!canManageIntegrations(ctx.membership.role) && row.createdById !== ctx.membership.id)) {
      throw new AppError(404, 'API_KEY_NOT_FOUND', 'API key not found');
    }
    if (row.revokedAt) return;
    await tx.apiKey.updateMany({ where: { id, organizationId }, data: { revokedAt: new Date() } });
    await audit.record(tx, {
      organizationId,
      actorId: ctx.user.id,
      action: 'api_key.revoked',
      resourceType: 'api_key',
      resourceId: id,
      metadata: { name: row.name, prefix: row.prefix },
    });
  });
}
