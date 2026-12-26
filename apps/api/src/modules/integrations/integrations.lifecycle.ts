import type { Prisma } from '@prisma/client';
import * as audit from '../audit/audit.service';
import * as repo from './integrations.repository';

export const OUTBOX_INTEGRATIONS_DISABLED = 'integration.connections_disabled';

/**
 * Called by `members.remove` (leaving, removal and offboarding) inside its transaction, BEFORE the
 * membership is deleted, because deleting it clears `created_by_id`. Disables what the person
 * connected, forgets the secrets and leaves a note in the outbox so the owner is emailed only if
 * the removal really commits.
 */
export async function disableForMember(
  tx: Prisma.TransactionClient,
  input: { organizationId: string; memberId: string; memberName: string; actorId: string },
) {
  const { organizationId, memberId, memberName, actorId } = input;
  const mine = await tx.integrationConnection.findMany({
    where: { organizationId, createdById: memberId },
    select: { id: true, kind: true, status: true, secret: true },
  });
  const live = mine.filter((c) => c.status !== 'disabled' || c.secret !== null);
  // Phase I1: their API keys stop too.
  const keys = await tx.apiKey.findMany({
    where: { organizationId, createdById: memberId, revokedAt: null },
    select: { id: true, name: true, prefix: true },
  });
  // Phase I2: their webhooks stop and the signing secrets are deleted.
  const hooks = await tx.webhookSubscription.findMany({
    where: { organizationId, createdById: memberId, status: { not: 'disabled' } },
    select: { id: true, name: true },
  });
  if (live.length === 0 && keys.length === 0 && hooks.length === 0) return;
  await tx.webhookSubscription.updateMany({
    where: { organizationId, id: { in: hooks.map((h) => h.id) } },
    data: { status: 'disabled', secret: null },
  });
  for (const h of hooks) {
    await audit.record(tx, {
      organizationId,
      actorId,
      action: 'webhook.paused',
      resourceType: 'webhook',
      resourceId: h.id,
      metadata: { name: h.name, member: memberName, reason: 'member_removed' },
    });
  }
  await tx.apiKey.updateMany({
    where: { organizationId, id: { in: keys.map((k) => k.id) } },
    data: { revokedAt: new Date() },
  });
  for (const k of keys) {
    await audit.record(tx, {
      organizationId,
      actorId,
      action: 'api_key.revoked',
      resourceType: 'api_key',
      resourceId: k.id,
      metadata: { name: k.name, prefix: k.prefix, member: memberName, reason: 'member_removed' },
    });
  }

  await repo.updateConnections(
    { organizationId, id: { in: live.map((c) => c.id) } },
    { status: 'disabled', secret: null },
    tx,
  );
  for (const c of live) {
    await audit.record(tx, {
      organizationId,
      actorId,
      action: 'integration.connection_disabled',
      resourceType: 'integration',
      resourceId: c.id,
      metadata: { kind: c.kind, member: memberName, reason: 'member_removed' },
    });
  }
  // The worker's outbox sweep picks this up after the commit.
  await tx.outboxEvent.create({
    data: {
      organizationId,
      type: OUTBOX_INTEGRATIONS_DISABLED,
      payload: { memberName, kinds: [...live.map((c) => c.kind), ...(keys.length ? ['api_key'] : []), ...(hooks.length ? ['webhook'] : [])] },
    },
  });
}
