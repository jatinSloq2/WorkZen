import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';

// Counts and metadata only. Every query here is a COUNT, a SUM, a MAX or a read of the columns of
// organizations, users and the platform tables. No query reads an issue, comment, description,
// attachment name or custom field value.

const n = (v: unknown) => Number(v ?? 0);

/** The where of the organization list: status, and a search over name, slug and owner email only. */
export function orgWhere(q: string | undefined, status: 'active' | 'suspended' | undefined): Prisma.OrganizationWhereInput {
  return {
    ...(status === 'suspended' ? { suspendedAt: { not: null } } : {}),
    ...(status === 'active' ? { suspendedAt: null } : {}),
    ...(q
      ? {
          OR: [
            { name: { contains: q } },
            { slug: { contains: q } },
            { members: { some: { role: 'owner' as const, user: { email: { contains: q } } } } },
          ],
        }
      : {}),
  };
}

export const listOrgs = (where: Prisma.OrganizationWhereInput, skip: number, take: number) =>
  prisma.organization.findMany({
    where,
    orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
    skip,
    take,
    select: { id: true, name: true, slug: true, createdAt: true, suspendedAt: true },
  });

export const countOrgs = (where: Prisma.OrganizationWhereInput) => prisma.organization.count({ where });

export const findOrg = (id: string) =>
  prisma.organization.findUnique({
    where: { id },
    select: { id: true, name: true, slug: true, createdAt: true, suspendedAt: true, suspendedReason: true },
  });

/** The first owner of each workspace: name and email, nothing else about anyone. */
export async function ownersOf(ids: string[]) {
  if (ids.length === 0) return new Map<string, { name: string; email: string }>();
  const rows = await prisma.organizationMember.findMany({
    where: { organizationId: { in: ids }, role: 'owner' },
    orderBy: [{ joinedAt: 'asc' }, { id: 'asc' }],
    select: { organizationId: true, user: { select: { name: true, email: true } } },
  });
  const out = new Map<string, { name: string; email: string }>();
  for (const r of rows) if (!out.has(r.organizationId)) out.set(r.organizationId, r.user);
  return out;
}

/** COUNT ... GROUP BY for the organizations on the page. No rows are loaded. */
export async function countsFor(ids: string[]) {
  const empty = new Map<string, number>();
  if (ids.length === 0) return { members: empty, projects: empty, issues: empty };
  const [members, projects, issues] = await Promise.all([
    prisma.organizationMember.groupBy({ by: ['organizationId'], where: { organizationId: { in: ids } }, _count: { _all: true } }),
    prisma.project.groupBy({ by: ['organizationId'], where: { organizationId: { in: ids } }, _count: { _all: true } }),
    prisma.issue.groupBy({ by: ['organizationId'], where: { organizationId: { in: ids }, deletedAt: null }, _count: { _all: true } }),
  ]);
  const map = (rows: { organizationId: string; _count: { _all: number } }[]) =>
    new Map(rows.map((r) => [r.organizationId, r._count._all]));
  return { members: map(members), projects: map(projects), issues: map(issues) };
}

/**
 * The newest of two things, per workspace: the last time any member's session was seen (a person's
 * session counts for every workspace they belong to) and the newest entry of the workspace's own
 * audit log.
 */
export async function lastActivity(ids: string[]) {
  const out = new Map<string, Date>();
  if (ids.length === 0) return out;
  const list = Prisma.join(ids);
  const [sessions, audit] = await Promise.all([
    prisma.$queryRaw<{ organization_id: string; at: Date }[]>(Prisma.sql`
      SELECT m.organization_id AS organization_id, MAX(s.last_seen_at) AS at
      FROM organization_members m JOIN sessions s ON s.user_id = m.user_id
      WHERE m.organization_id IN (${list}) GROUP BY m.organization_id`),
    prisma.$queryRaw<{ organization_id: string; at: Date }[]>(Prisma.sql`
      SELECT organization_id, MAX(created_at) AS at FROM activity_logs
      WHERE organization_id IN (${list}) GROUP BY organization_id`),
  ]);
  for (const r of [...sessions, ...audit]) {
    if (!r.at) continue;
    const at = new Date(r.at);
    const have = out.get(r.organization_id);
    if (!have || have < at) out.set(r.organization_id, at);
  }
  return out;
}

/** Bytes of live attachments, as a SUM. File names are never read. */
export async function storageBytes(organizationId?: string): Promise<number> {
  const r = await prisma.attachment.aggregate({
    _sum: { size: true },
    where: { ...(organizationId ? { organizationId } : {}), deletedAt: null },
  });
  return n(r._sum.size);
}

// ---------- Audit ----------

export const writeAudit = (
  db: Prisma.TransactionClient | typeof prisma,
  data: {
    staffUserId: string;
    staffEmail: string;
    action: string;
    organizationId?: string | null;
    reason?: string | null;
    metadata?: Prisma.InputJsonValue;
    ip?: string | null;
  },
) =>
  db.platformAuditLog.create({
    data: {
      staffUserId: data.staffUserId,
      staffEmail: data.staffEmail,
      action: data.action,
      organizationId: data.organizationId ?? null,
      reason: data.reason ?? null,
      metadata: data.metadata,
      ip: data.ip?.slice(0, 45) ?? null,
    },
  });

export const recentView = (staffUserId: string, organizationId: string, since: Date) =>
  prisma.platformAuditLog.findFirst({
    where: { staffUserId, organizationId, action: 'org.viewed', createdAt: { gte: since } },
    select: { id: true },
  });

export const listAudit = (where: Prisma.PlatformAuditLogWhereInput, skip: number, take: number) =>
  prisma.platformAuditLog.findMany({
    where,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    skip,
    take,
    select: { id: true, staffEmail: true, action: true, organizationId: true, reason: true, createdAt: true },
  });

export const countAudit = (where: Prisma.PlatformAuditLogWhereInput) => prisma.platformAuditLog.count({ where });

export async function orgNames(ids: (string | null)[]) {
  const real = [...new Set(ids.filter((i): i is string => Boolean(i)))];
  if (real.length === 0) return new Map<string, string>();
  const rows = await prisma.organization.findMany({ where: { id: { in: real } }, select: { id: true, name: true } });
  return new Map(rows.map((r) => [r.id, r.name]));
}

// ---------- Health ----------

export async function outboxBacklog(now: Date) {
  const fiveMinutesAgo = new Date(now.getTime() - 5 * 60_000);
  const [pending, old] = await Promise.all([
    prisma.outboxEvent.count({ where: { processedAt: null } }),
    prisma.outboxEvent.count({ where: { processedAt: null, createdAt: { lt: fiveMinutesAgo } } }),
  ]);
  return { pending, pendingOlderThanFiveMinutes: old };
}

export async function emailDeliveryBacklog() {
  const [pending, failed] = await Promise.all([
    prisma.notificationDelivery.count({ where: { status: 'pending' } }),
    prisma.notificationDelivery.count({ where: { status: 'dead' } }),
  ]);
  return { pending, failed };
}

export async function pingDatabase(): Promise<boolean> {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return true;
  } catch {
    return false;
  }
}

// ---------- Usage (aggregated in SQL) ----------

export async function signupsPerDay(since: Date) {
  const rows = await prisma.$queryRaw<{ d: string; c: bigint | number }[]>(Prisma.sql`
    SELECT DATE_FORMAT(created_at, '%Y-%m-%d') AS d, COUNT(*) AS c
    FROM users WHERE created_at >= ${since} GROUP BY d`);
  return new Map(rows.map((r) => [r.d, n(r.c)]));
}

export async function signupsPerWeek(since: Date) {
  const rows = await prisma.$queryRaw<{ w: string; c: bigint | number }[]>(Prisma.sql`
    SELECT DATE_FORMAT(DATE_SUB(DATE(created_at), INTERVAL WEEKDAY(created_at) DAY), '%Y-%m-%d') AS w, COUNT(*) AS c
    FROM users WHERE created_at >= ${since} GROUP BY w ORDER BY w`);
  return rows.map((r) => ({ weekStart: r.w, count: n(r.c) }));
}

export async function activeOrganizations(since: Date) {
  const rows = await prisma.$queryRaw<{ c: bigint | number }[]>(Prisma.sql`
    SELECT COUNT(DISTINCT t.org) AS c FROM (
      SELECT m.organization_id AS org FROM sessions s
        JOIN organization_members m ON m.user_id = s.user_id WHERE s.last_seen_at >= ${since}
      UNION
      SELECT organization_id AS org FROM activity_logs WHERE created_at >= ${since}
    ) t`);
  return n(rows[0]?.c);
}

export async function totals() {
  const [organizations, users, projects, issues, storage] = await Promise.all([
    prisma.organization.count(),
    prisma.user.count(),
    prisma.project.count(),
    prisma.issue.count({ where: { deletedAt: null } }),
    storageBytes(),
  ]);
  return { organizations, users, projects, issues, storageBytes: storage };
}
