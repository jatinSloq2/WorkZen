import { randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { AppError } from '../../lib/errors';
import { openIntegrationSecret, sealIntegrationSecret } from '../../lib/integration-secrets';
import { prisma } from '../../lib/prisma';
import { isOrgSuspended } from '../../lib/suspension';
import type { OrgContext } from '../../middleware/organization';
import * as audit from '../audit/audit.service';
import { canManageIntegrations, forbidden } from './integrations.permissions';
import * as repo from './integrations.repository';
import { INTEGRATION_KINDS, type IntegrationKindName } from './integrations.schemas';

type Row = NonNullable<Awaited<ReturnType<typeof repo.findConnection>>>;

const notFound = () => new AppError(404, 'CONNECTION_NOT_FOUND', 'Connection not found');
const context = (organizationId: string, id: string) => `integration:${organizationId}:${id}`;
const SECRET_LOOKING = /secret|token|password|private_?key|api_?key/i;

/** Some MariaDB setups hand JSON back as text, so accept both. */
const readConfig = (value: unknown): Record<string, unknown> =>
  typeof value === 'string'
    ? (JSON.parse(value) as Record<string, unknown>)
    : ((value ?? {}) as Record<string, unknown>);

/** `config` is shown to admins and logged nowhere, but it must never hold a secret. */
function assertNoSecrets(value: unknown) {
  if (!value || typeof value !== 'object') return;
  for (const [name, inner] of Object.entries(value)) {
    if (SECRET_LOOKING.test(name)) throw new Error(`Integration config must not hold secrets: ${name}`);
    assertNoSecrets(inner);
  }
}

/** The only shape that leaves the server. The secret is never part of it. */
export const toConnectionDto = (row: Row) => ({
  id: row.id,
  kind: row.kind,
  status: row.status,
  config: readConfig(row.config),
  hasSecret: row.secret !== null,
  createdBy: row.createdBy ? { id: row.createdBy.id, name: row.createdBy.user.name } : null,
  lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
  lastError: row.lastError,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
});

function assertMayManage(ctx: OrgContext) {
  if (!canManageIntegrations(ctx.membership.role)) throw forbidden();
}

export async function overview(ctx: OrgContext) {
  assertMayManage(ctx);
  const [settings, connections] = await Promise.all([
    repo.listSettings(ctx.organization.id),
    repo.listConnections(ctx.organization.id),
  ]);
  const enabled = new Set(settings.filter((s) => s.enabled).map((s) => s.kind));
  return {
    settings: INTEGRATION_KINDS.map((kind) => ({ kind, enabled: enabled.has(kind) })),
    connections: connections.map(toConnectionDto),
  };
}

export async function setEnabled(ctx: OrgContext, kind: IntegrationKindName, enabled: boolean) {
  assertMayManage(ctx);
  const organizationId = ctx.organization.id;
  await prisma.$transaction(async (tx) => {
    const current = await repo.findSetting(organizationId, kind, tx);
    if ((current?.enabled ?? false) === enabled) return;
    await repo.saveSetting(organizationId, kind, enabled, tx);
    await audit.record(tx, {
      organizationId,
      actorId: ctx.user.id,
      action: enabled ? 'integration.enabled' : 'integration.disabled',
      resourceType: 'integration',
      metadata: { kind },
    });
  });
  return { kind, enabled };
}

/**
 * For the phases that connect a service (Slack, GitHub...). There is deliberately no generic HTTP
 * endpoint: each integration validates what it stores, then calls this.
 */
export async function createConnection(
  ctx: OrgContext,
  input: { kind: IntegrationKindName; config?: Record<string, unknown>; secret?: string },
) {
  assertMayManage(ctx);
  const organizationId = ctx.organization.id;
  assertNoSecrets(input.config);
  const id = randomUUID();
  const secret = input.secret ? sealIntegrationSecret(input.secret, context(organizationId, id)) : null;

  const row = await prisma.$transaction(async (tx) => {
    if (!(await repo.findSetting(organizationId, input.kind, tx))?.enabled) {
      throw new AppError(409, 'INTEGRATION_OFF', 'Turn this integration on first');
    }
    const created = await repo.createConnection(
      {
        id,
        organizationId,
        kind: input.kind,
        createdById: ctx.membership.id,
        config: (input.config ?? {}) as Prisma.InputJsonValue,
        secret,
      },
      tx,
    );
    await audit.record(tx, {
      organizationId,
      actorId: ctx.user.id,
      action: 'integration.connected',
      resourceType: 'integration',
      resourceId: id,
      metadata: { kind: input.kind },
    });
    return created;
  });
  return toConnectionDto(row);
}

/** Stops the connection and forgets its secret. Connecting again needs a new secret. */
export async function disable(ctx: OrgContext, id: string) {
  assertMayManage(ctx);
  const organizationId = ctx.organization.id;
  const row = await prisma.$transaction(async (tx) => {
    const found = await repo.findConnection(organizationId, id, tx);
    if (!found) throw notFound();
    if (found.status === 'disabled') return found;
    await repo.updateConnections({ organizationId, id }, { status: 'disabled', secret: null }, tx);
    await audit.record(tx, {
      organizationId,
      actorId: ctx.user.id,
      action: 'integration.connection_disabled',
      resourceType: 'integration',
      resourceId: id,
      metadata: { kind: found.kind },
    });
    return { ...found, status: 'disabled' as const, secret: null };
  });
  return toConnectionDto(row);
}

/** Removes the connection and its stored secret. */
export async function disconnect(ctx: OrgContext, id: string) {
  assertMayManage(ctx);
  const organizationId = ctx.organization.id;
  await prisma.$transaction(async (tx) => {
    const found = await repo.findConnection(organizationId, id, tx);
    if (!found || (await repo.deleteConnection(organizationId, id, tx)) !== 1) throw notFound();
    await audit.record(tx, {
      organizationId,
      actorId: ctx.user.id,
      action: 'integration.disconnected',
      resourceType: 'integration',
      resourceId: id,
      metadata: { kind: found.kind },
    });
  });
}

/**
 * THE gate for every outgoing call and inbound event of later phases. Returns null, meaning "do
 * nothing", when the workspace is suspended, the integration is off, the connection is not active,
 * or the person who made it is gone. Reactivating a workspace needs no other step.
 */
export async function usableConnection(organizationId: string, id: string) {
  if (await isOrgSuspended(organizationId)) return null;
  const row = await repo.findConnection(organizationId, id);
  if (!row || row.status !== 'active' || !row.createdBy) return null;
  if (!(await repo.findSetting(organizationId, row.kind))?.enabled) return null;
  return {
    id: row.id,
    kind: row.kind,
    config: readConfig(row.config),
    secret: row.secret ? openIntegrationSecret(row.secret, context(organizationId, row.id)) : null,
  };
}

export async function recordUse(organizationId: string, id: string) {
  await repo.updateConnections({ organizationId, id }, { lastUsedAt: new Date(), lastError: null });
}

/** `message` must not contain a secret, a token or a response body that might. */
export async function recordError(organizationId: string, id: string, message: string) {
  await repo.updateConnections(
    { organizationId, id, status: 'active' },
    { status: 'error', lastError: message.slice(0, 500) },
  );
}
