import { AUDIT_RETENTION_MIN_DAYS, type AuditRetentionDto, type AuditRetentionInput } from '@work/shared';
import { prisma } from '../../lib/prisma';
import type { OrgContext } from '../../middleware/organization';
import * as repo from './audit.repository';
import * as audit from './audit.service';

const toDto = (days: number | null): AuditRetentionDto => ({
  days,
  minDays: AUDIT_RETENTION_MIN_DAYS,
});

export async function get(ctx: OrgContext): Promise<AuditRetentionDto> {
  return toDto(await repo.getRetentionDays(ctx.organization.id));
}

/**
 * Changes how long audit entries are kept: null for forever, otherwise at least 365 days. The
 * change itself is logged in the same transaction, and that entry is always newer than any cutoff.
 * Nothing is deleted here; the retention job does that, in batches.
 */
export async function set(ctx: OrgContext, input: AuditRetentionInput): Promise<AuditRetentionDto> {
  const { organization, user } = ctx;
  const current = await repo.getRetentionDays(organization.id);
  if (current === input.days) return toDto(current);

  await prisma.$transaction(async (tx) => {
    await repo.setRetentionDays(organization.id, input.days, tx);
    await audit.record(tx, {
      organizationId: organization.id,
      actorId: user.id,
      action: 'audit.retention_changed',
      resourceType: 'organization',
      resourceId: organization.id,
      metadata: { from: current, to: input.days },
    });
  });
  return toDto(input.days);
}
