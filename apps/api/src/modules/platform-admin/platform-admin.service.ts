import type { Prisma } from '@prisma/client';
import {
  OUTBOX_PLATFORM_ORG_REACTIVATED,
  OUTBOX_PLATFORM_ORG_SUSPENDED,
  PLATFORM_DETAIL_AUDIT,
  PLATFORM_ERROR_CHARS,
  PLATFORM_FAILED_JOBS,
  PLATFORM_USAGE_DAYS,
  PLATFORM_VIEW_AUDIT_MINUTES,
  addDays,
  type PlatformAuditEntryDto,
  type PlatformAuditQuery,
  type PlatformHealthDto,
  type PlatformOrgDetailDto,
  type PlatformOrgListQuery,
  type PlatformOrgRowDto,
  type PlatformPageDto,
  type PlatformUsageDto,
} from '@work/shared';
import { pingRedis, queueStats } from '../../jobs/queues';
import { relayOutboxEvent } from '../../jobs/outbox';
import { AppError } from '../../lib/errors';
import { pageOf, skipTake } from '../../lib/pagination';
import { prisma } from '../../lib/prisma';
import * as audit from '../audit/audit.service';
import type { StaffContext } from './platform-admin.gate';
import * as repo from './platform-admin.repository';

const notFound = () => new AppError(404, 'NOT_FOUND', 'Not found');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type OrgBase = { id: string; name: string; slug: string; createdAt: Date; suspendedAt: Date | null };

/** One page of organizations, with counts from COUNT queries. Exactly these fields and no others. */
async function rowsFor(orgs: OrgBase[]): Promise<PlatformOrgRowDto[]> {
  const ids = orgs.map((o) => o.id);
  const [owners, counts, activity] = await Promise.all([
    repo.ownersOf(ids),
    repo.countsFor(ids),
    repo.lastActivity(ids),
  ]);
  return orgs.map((o) => ({
    id: o.id,
    name: o.name,
    slug: o.slug,
    createdAt: o.createdAt.toISOString(),
    owner: owners.get(o.id) ?? null,
    memberCount: counts.members.get(o.id) ?? 0,
    projectCount: counts.projects.get(o.id) ?? 0,
    issueCount: counts.issues.get(o.id) ?? 0,
    lastActivityAt: activity.get(o.id)?.toISOString() ?? null,
    status: o.suspendedAt ? 'suspended' : 'active',
  }));
}

export async function listOrganizations(query: PlatformOrgListQuery): Promise<PlatformPageDto<PlatformOrgRowDto>> {
  const where = repo.orgWhere(query.q || undefined, query.status);
  const { skip, take } = skipTake(query.page, query.pageSize);
  const [orgs, total] = await Promise.all([repo.listOrgs(where, skip, take), repo.countOrgs(where)]);
  return pageOf(await rowsFor(orgs), total, query.page, query.pageSize);
}

async function toAuditDtos(
  rows: { id: string; staffEmail: string; action: string; organizationId: string | null; reason: string | null; createdAt: Date }[],
): Promise<PlatformAuditEntryDto[]> {
  const names = await repo.orgNames(rows.map((r) => r.organizationId));
  return rows.map((r) => ({
    id: r.id,
    staffEmail: r.staffEmail,
    action: r.action,
    organizationId: r.organizationId,
    organizationName: r.organizationId ? (names.get(r.organizationId) ?? null) : null,
    reason: r.reason,
    createdAt: r.createdAt.toISOString(),
  }));
}

/** The detail page. Opening it is itself recorded, once per staff, organization and hour. */
export async function organizationDetail(
  who: StaffContext,
  organizationId: string,
  ip: string | undefined,
  options: { recordView?: boolean; now?: Date } = {},
): Promise<PlatformOrgDetailDto> {
  const now = options.now ?? new Date();
  if (!UUID.test(organizationId)) throw notFound();
  const org = await repo.findOrg(organizationId);
  if (!org) throw notFound();

  const since = new Date(now.getTime() - PLATFORM_VIEW_AUDIT_MINUTES * 60_000);
  if (options.recordView !== false && !(await repo.recentView(who.user.id, org.id, since))) {
    await repo.writeAudit(prisma, {
      staffUserId: who.user.id,
      staffEmail: who.user.email,
      action: 'org.viewed',
      organizationId: org.id,
      ip,
    });
  }

  const [[row], storage, recent] = await Promise.all([
    rowsFor([org]),
    repo.storageBytes(org.id),
    repo.listAudit({ organizationId: org.id }, 0, PLATFORM_DETAIL_AUDIT),
  ]);
  return {
    ...row!,
    storageBytes: storage,
    suspendedAt: org.suspendedAt?.toISOString() ?? null,
    suspendedReason: org.suspendedReason,
    recentAudit: await toAuditDtos(recent),
  };
}

// ---------- Suspend and reactivate ----------

/**
 * One transaction writes all of: the organization's new state, the platform audit entry, the
 * organization's own audit entry (visible to its owner) and the outbox event that emails the owner.
 * If any of them fails, none remain. The email goes out after the commit.
 */
async function changeSuspension(
  who: StaffContext,
  organizationId: string,
  reason: string,
  ip: string | undefined,
  suspend: boolean,
) {
  if (!UUID.test(organizationId)) throw notFound();
  const eventId = await prisma.$transaction(async (tx) => {
    // Locks the row, so two staff acting at once cannot both succeed.
    await tx.$queryRaw`SELECT id FROM organizations WHERE id = ${organizationId} FOR UPDATE`;
    const org = await tx.organization.findUnique({ where: { id: organizationId }, select: { id: true, suspendedAt: true } });
    if (!org) throw notFound();
    if (suspend && org.suspendedAt) {
      throw new AppError(409, 'ORG_ALREADY_SUSPENDED', 'This organization is already suspended');
    }
    if (!suspend && !org.suspendedAt) {
      throw new AppError(409, 'ORG_NOT_SUSPENDED', 'This organization is not suspended');
    }
    await tx.organization.update({
      where: { id: organizationId },
      data: suspend
        ? { suspendedAt: new Date(), suspendedReason: reason, suspendedByStaffId: who.staff.id }
        : { suspendedAt: null, suspendedReason: null, suspendedByStaffId: null },
    });
    await repo.writeAudit(tx, {
      staffUserId: who.user.id,
      staffEmail: who.user.email,
      action: suspend ? 'org.suspended' : 'org.reactivated',
      organizationId,
      reason,
      ip,
    });
    // Actor null: the workspace's log says the service staff did it, not who. The reason is shown.
    await audit.record(tx, {
      organizationId,
      actorId: null,
      action: suspend ? 'organization.suspended' : 'organization.reactivated',
      resourceType: 'organization',
      resourceId: organizationId,
      metadata: { reason },
    });
    const event = await tx.outboxEvent.create({
      data: {
        organizationId,
        type: suspend ? OUTBOX_PLATFORM_ORG_SUSPENDED : OUTBOX_PLATFORM_ORG_REACTIVATED,
        payload: {},
      },
      select: { id: true },
    });
    return event.id;
  });
  await relayOutboxEvent(eventId);
  return organizationDetail(who, organizationId, ip, { recordView: false });
}

export const suspendOrganization = (who: StaffContext, id: string, reason: string, ip: string | undefined) =>
  changeSuspension(who, id, reason, ip, true);

export const reactivateOrganization = (who: StaffContext, id: string, reason: string, ip: string | undefined) =>
  changeSuspension(who, id, reason, ip, false);

// ---------- Health ----------

const cut = (text: string) => (text.length > PLATFORM_ERROR_CHARS ? `${text.slice(0, PLATFORM_ERROR_CHARS - 1)}…` : text);
const iso = (ms: number | null) => (ms === null ? null : new Date(ms).toISOString());

export async function health(now = new Date()): Promise<PlatformHealthDto> {
  const [stats, redisOk, databaseOk, outbox, emailDeliveries] = await Promise.all([
    queueStats(PLATFORM_FAILED_JOBS).catch(() => []),
    pingRedis(),
    repo.pingDatabase(),
    repo.outboxBacklog(now),
    repo.emailDeliveryBacklog(),
  ]);
  const newest = stats.reduce<number | null>(
    (best, q) => (q.lastCompletedOn !== null && (best === null || q.lastCompletedOn > best) ? q.lastCompletedOn : best),
    null,
  );
  return {
    checkedAt: now.toISOString(),
    queues: stats.map((q) => ({
      name: q.name,
      counts: q.counts,
      failed: q.failed.slice(0, PLATFORM_FAILED_JOBS).map((j) => ({
        name: j.name,
        at: iso(j.finishedOn),
        attempts: j.attemptsMade,
        error: cut(j.failedReason),
      })),
    })),
    worker: {
      heartbeat: 'none',
      lastCompletedAt: iso(newest),
      lastCompletedAgeSeconds: newest === null ? null : Math.max(0, Math.round((now.getTime() - newest) / 1000)),
    },
    outbox,
    emailDeliveries,
    database: { ok: databaseOk },
    redis: { ok: redisOk },
  };
}

// ---------- Usage ----------

export async function usage(now = new Date()): Promise<PlatformUsageDto> {
  const today = now.toISOString().slice(0, 10);
  const first = addDays(today, -(PLATFORM_USAGE_DAYS - 1));
  const since = new Date(`${first}T00:00:00.000Z`);
  const [perDay, perWeek, active7, active30, totals] = await Promise.all([
    repo.signupsPerDay(since),
    repo.signupsPerWeek(since),
    repo.activeOrganizations(new Date(now.getTime() - 7 * 86_400_000)),
    repo.activeOrganizations(new Date(now.getTime() - 30 * 86_400_000)),
    repo.totals(),
  ]);
  const signupsPerDay = Array.from({ length: PLATFORM_USAGE_DAYS }, (_, i) => {
    const date = addDays(first, i);
    return { date, count: perDay.get(date) ?? 0 };
  });
  return {
    generatedAt: now.toISOString(),
    signupsPerDay,
    signupsPerWeek: perWeek,
    activeOrganizations: { last7Days: active7, last30Days: active30 },
    totals,
  };
}

// ---------- Audit ----------

export async function auditTrail(query: PlatformAuditQuery): Promise<PlatformPageDto<PlatformAuditEntryDto>> {
  const where: Prisma.PlatformAuditLogWhereInput = {};
  const { skip, take } = skipTake(query.page, query.pageSize);
  const [rows, total] = await Promise.all([repo.listAudit(where, skip, take), repo.countAudit(where)]);
  return pageOf(await toAuditDtos(rows), total, query.page, query.pageSize);
}
