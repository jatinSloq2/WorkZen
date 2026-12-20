import { randomBytes } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { REPORT_OVERDUE_LIST_MAX } from '@work/shared';
import { prisma } from '../../lib/prisma';

/*
 * Phase 11B: the database side of the reports.
 *
 * HOW A REPORT READS THE DATABASE (and why it never holds the issues in memory):
 *
 *  1. The caller builds ONE Prisma `where` for "the issues this report is about": organization,
 *     Phase 5/11A visibility (`visibleTo`), merged-away out, archived projects out, project or team
 *     scope and the Phase 11A filter tree. This file never builds a visibility rule of its own.
 *  2. The ids that `where` matches are copied, in keyset batches of `reportLimits.scopeBatch`, into
 *     a TEMPORARY table (`scope`) on one pinned connection (an interactive transaction). Only ids
 *     travel through the application, a batch at a time; nothing is kept.
 *  3. One INSERT ... SELECT turns the scope into `flow`: one row per issue with its current
 *     status category, when work started and when it was completed (from the status history),
 *     due date, estimate and assignee. Every flow measure then reads `flow`.
 *  4. Each measure is one aggregate query (COUNT, SUM, AVG, window functions for the median and
 *     the 85th percentile) that returns a handful of rows: one per period, project or bucket.
 *
 * Because every table a query touches is either `scope`/`flow` (visible issues only) or is joined
 * to them, nothing about an issue the caller cannot see can reach a total, a series, an age or a
 * count. The temporary tables belong to this connection and are dropped at the end.
 *
 * MySQL cannot open one temporary table twice in the same statement, so each query below names
 * `flow` (and `per`) once.
 */

/** Limits a test can lower. Production never changes them. */
export const reportLimits = { scopeBatch: 5_000 };

/** What the last report did, so a test can assert the approach and not only the time. */
export const reportMetrics = {
  /** SQL statements run for the aggregates (not counting the scope load). */
  statements: 0,
  /** Batches of ids copied into the scope table. */
  scopeBatches: 0,
  idsLoaded: 0,
  /** The most rows any single aggregate statement returned. */
  maxRowsReturned: 0,
};

export function resetReportMetrics() {
  reportMetrics.statements = 0;
  reportMetrics.scopeBatches = 0;
  reportMetrics.idsLoaded = 0;
  reportMetrics.maxRowsReturned = 0;
}

export type PeriodRow = { idx: number; from: string; to: string; startsAt: Date; endsAt: Date };

export type ReportSession = {
  organizationId: string;
  /** Instants [start, end) covering the whole range in the organization's time zone. */
  start: Date;
  end: Date;
  now: Date;
  /** Today in the organization's time zone, as midnight UTC of that date (for DATE comparisons). */
  today: Date;
  q: <R>(sql: Prisma.Sql) => Promise<R[]>;
  scope: Prisma.Sql;
  flow: Prisma.Sql;
  per: Prisma.Sql;
};

export type OpenReport = {
  organizationId: string;
  /** Everything that decides which issues the report is about, visibility included. */
  where: Prisma.IssueWhereInput;
  periods: PeriodRow[];
  start: Date;
  end: Date;
  now: Date;
  today: Date;
};

const CHARSET = Prisma.raw('DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');

export const num = (v: unknown): number => (v === null || v === undefined ? 0 : Number(v));
export const numOrNull = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

/**
 * Runs `run` with the scope and flow tables ready. One transaction, so every statement sees the
 * same snapshot and the temporary tables live on one connection.
 */
export async function withReportData<T>(open: OpenReport, run: (s: ReportSession) => Promise<T>): Promise<T> {
  resetReportMetrics();
  const suffix = randomBytes(6).toString('hex');
  const names = { scope: `rpt_scope_${suffix}`, flow: `rpt_flow_${suffix}`, per: `rpt_per_${suffix}` };
  const scope = Prisma.raw(names.scope);
  const flow = Prisma.raw(names.flow);
  const per = Prisma.raw(names.per);
  const { organizationId } = open;

  return prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`CREATE TEMPORARY TABLE ${scope} (issue_id CHAR(36) NOT NULL, PRIMARY KEY (issue_id)) ${CHARSET}`;
      try {
        // 2. The scope: ids only, a batch at a time.
        let last: string | null = null;
        for (;;) {
          const rows: { id: string }[] = await tx.issue.findMany({
            where: { AND: [open.where, ...(last ? [{ id: { gt: last } }] : [])] },
            select: { id: true },
            orderBy: { id: 'asc' },
            take: reportLimits.scopeBatch,
          });
          if (rows.length === 0) break;
          reportMetrics.scopeBatches += 1;
          reportMetrics.idsLoaded += rows.length;
          await tx.$executeRaw`INSERT INTO ${scope} (issue_id) VALUES ${Prisma.join(rows.map((r) => Prisma.sql`(${r.id})`))}`;
          last = rows[rows.length - 1]!.id;
          if (rows.length < reportLimits.scopeBatch) break;
        }

        // The periods, with the instants they start and end in the organization's time zone.
        await tx.$executeRaw`CREATE TEMPORARY TABLE ${per} (
          idx INT NOT NULL, from_day DATE NOT NULL, to_day DATE NOT NULL,
          starts_at DATETIME(3) NOT NULL, ends_at DATETIME(3) NOT NULL, PRIMARY KEY (idx)
        ) ${CHARSET}`;
        if (open.periods.length > 0) {
          await tx.$executeRaw`INSERT INTO ${per} (idx, from_day, to_day, starts_at, ends_at) VALUES ${Prisma.join(
            open.periods.map(
              (p) => Prisma.sql`(${p.idx}, ${new Date(`${p.from}T00:00:00.000Z`)}, ${new Date(`${p.to}T00:00:00.000Z`)}, ${p.startsAt}, ${p.endsAt})`,
            ),
          )}`;
        }

        // 3. The flow table.
        await tx.$executeRaw`CREATE TEMPORARY TABLE ${flow} (
          issue_id CHAR(36) NOT NULL,
          project_id CHAR(36) NOT NULL,
          category VARCHAR(16) NOT NULL,
          assignee_id CHAR(36) NULL,
          created_at DATETIME(3) NOT NULL,
          started_at DATETIME(3) NULL,
          completed_at DATETIME(3) NULL,
          due_date DATE NULL,
          estimate_hours DECIMAL(6,2) NULL,
          PRIMARY KEY (issue_id),
          KEY flow_project (project_id),
          KEY flow_created (created_at),
          KEY flow_completed (completed_at)
        ) ${CHARSET}`;
        await tx.$executeRaw`
          INSERT INTO ${flow}
            (issue_id, project_id, category, assignee_id, created_at, started_at, completed_at, due_date, estimate_hours)
          SELECT i.id, i.project_id, cs.category, i.assignee_id, i.created_at,
            (SELECT MIN(h.created_at)
               FROM issue_status_history h
               JOIN issue_statuses hs ON hs.id = h.to_status_id AND hs.organization_id = h.organization_id
              WHERE h.organization_id = i.organization_id AND h.issue_id = i.id AND hs.category = 'in_progress'),
            CASE WHEN cs.category = 'done' THEN
              (SELECT MAX(h.created_at)
                 FROM issue_status_history h
                 JOIN issue_statuses hs ON hs.id = h.to_status_id AND hs.organization_id = h.organization_id
                WHERE h.organization_id = i.organization_id AND h.issue_id = i.id AND hs.category = 'done')
            END,
            i.due_date, i.estimate_hours
          FROM ${scope} s
          JOIN issues i ON i.id = s.issue_id AND i.organization_id = ${organizationId}
          JOIN issue_statuses cs ON cs.id = i.status_id AND cs.organization_id = i.organization_id`;

        const session: ReportSession = {
          organizationId,
          start: open.start,
          end: open.end,
          now: open.now,
          today: open.today,
          scope,
          flow,
          per,
          q: async <R>(sql: Prisma.Sql) => {
            const rows = await tx.$queryRaw<R[]>(sql);
            reportMetrics.statements += 1;
            reportMetrics.maxRowsReturned = Math.max(reportMetrics.maxRowsReturned, rows.length);
            return rows;
          },
        };
        return await run(session);
      } finally {
        // The connection goes back to the pool, so the tables must not outlive the request.
        for (const name of [names.flow, names.per, names.scope]) {
          await tx.$executeRawUnsafe(`DROP TEMPORARY TABLE IF EXISTS ${name}`).catch(() => undefined);
        }
      }
    },
    { timeout: 120_000, maxWait: 15_000 },
  );
}

// ---------- Aggregates ----------

export type StatRow = { n: number; mean: number | null; median: number | null; p85: number | null };

/**
 * Count, mean, median and 85th percentile per bucket, in SQL. `inner` selects `bucket` and `x`
 * (the value). Median: the middle value, or the mean of the two middle ones. 85th percentile:
 * nearest rank, the value at rank ceil(0.85 * n). Window functions, so it runs on MySQL 8.
 */
export async function stats(
  s: ReportSession,
  inner: Prisma.Sql,
): Promise<Map<string, StatRow>> {
  const rows = await s.q<{ bucket: unknown; n: unknown; mean: unknown; median: unknown; p85: unknown }>(Prisma.sql`
    SELECT t.bucket AS bucket, COUNT(*) AS n, AVG(t.x) AS mean,
      AVG(CASE WHEN t.rn IN (FLOOR((t.cnt + 1) / 2), CEIL((t.cnt + 1) / 2)) THEN t.x END) AS median,
      MAX(CASE WHEN t.rn = CEIL(0.85 * t.cnt) THEN t.x END) AS p85
    FROM (
      SELECT v.bucket AS bucket, v.x AS x,
        ROW_NUMBER() OVER (PARTITION BY v.bucket ORDER BY v.x) AS rn,
        COUNT(*) OVER (PARTITION BY v.bucket) AS cnt
      FROM (${inner}) v
    ) t
    GROUP BY t.bucket`);
  return new Map(
    rows.map((r) => [
      String(r.bucket),
      { n: num(r.n), mean: numOrNull(r.mean), median: numOrNull(r.median), p85: numOrNull(r.p85) },
    ]),
  );
}

const inPeriod = (column: Prisma.Sql, s: ReportSession) =>
  Prisma.sql`${column} >= ${s.start} AND ${column} < ${s.end}`;

/** Counts per period by when each issue was created (`created`) or completed (`completed`). */
export async function countsByPeriod(s: ReportSession, kind: 'created' | 'completed', assigneeId?: string) {
  const column = kind === 'created' ? Prisma.sql`f.created_at` : Prisma.sql`f.completed_at`;
  const rows = await s.q<{ idx: unknown; n: unknown }>(Prisma.sql`
    SELECT p.idx AS idx, COUNT(*) AS n
    FROM ${s.flow} f
    JOIN ${s.per} p ON ${column} >= p.starts_at AND ${column} < p.ends_at
    ${assigneeId ? Prisma.sql`WHERE f.assignee_id = ${assigneeId}` : Prisma.empty}
    GROUP BY p.idx`);
  return new Map(rows.map((r) => [num(r.idx), num(r.n)]));
}

/** Issues created and completed before the range began: the starting line of the burn-up. */
export async function baselines(s: ReportSession) {
  const [row] = await s.q<{ created: unknown; completed: unknown }>(Prisma.sql`
    SELECT COALESCE(SUM(CASE WHEN f.created_at < ${s.start} THEN 1 ELSE 0 END), 0) AS created,
           COALESCE(SUM(CASE WHEN f.completed_at IS NOT NULL AND f.completed_at < ${s.start} THEN 1 ELSE 0 END), 0) AS completed
    FROM ${s.flow} f`);
  return { created: num(row?.created), completed: num(row?.completed) };
}

/** Days from first start to completion, for issues completed in the range: overall (bucket "0") and per period. */
export async function cycleTime(s: ReportSession) {
  const overall = await stats(
    s,
    Prisma.sql`SELECT 0 AS bucket, TIMESTAMPDIFF(SECOND, f.started_at, f.completed_at) / 86400 AS x
      FROM ${s.flow} f
      WHERE f.started_at IS NOT NULL AND f.completed_at >= f.started_at AND ${inPeriod(Prisma.sql`f.completed_at`, s)}`,
  );
  const byPeriod = await stats(
    s,
    Prisma.sql`SELECT p.idx AS bucket, TIMESTAMPDIFF(SECOND, f.started_at, f.completed_at) / 86400 AS x
      FROM ${s.flow} f
      JOIN ${s.per} p ON f.completed_at >= p.starts_at AND f.completed_at < p.ends_at
      WHERE f.started_at IS NOT NULL AND f.completed_at >= f.started_at`,
  );
  return { overall: overall.get('0') ?? null, byPeriod };
}

/** Completed in the range but never started, and done with no completion date at all. */
export async function flowGaps(s: ReportSession) {
  const [row] = await s.q<{ missing: unknown; unknown: unknown }>(Prisma.sql`
    SELECT COALESCE(SUM(CASE WHEN f.completed_at IS NOT NULL AND ${inPeriod(Prisma.sql`f.completed_at`, s)}
                              AND (f.started_at IS NULL OR f.completed_at < f.started_at) THEN 1 ELSE 0 END), 0) AS missing,
           COALESCE(SUM(CASE WHEN f.category = 'done' AND f.completed_at IS NULL THEN 1 ELSE 0 END), 0) AS \`unknown\`
    FROM ${s.flow} f`);
  return { missing: num(row?.missing), unknown: num(row?.unknown) };
}

/** Review decisions in the range, how many asked for changes, and the wait for each answer. */
export async function reviews(s: ReportSession) {
  const org = s.organizationId;
  const [counts] = await s.q<{ decisions: unknown; changes: unknown }>(Prisma.sql`
    SELECT COUNT(*) AS decisions,
           COALESCE(SUM(CASE WHEN d.decision = 'changes_requested' THEN 1 ELSE 0 END), 0) AS changes
    FROM ${s.flow} f
    JOIN reviews d ON d.organization_id = ${org} AND d.issue_id = f.issue_id
      AND d.decision IN ('approved', 'changes_requested') AND ${inPeriod(Prisma.sql`d.created_at`, s)}`);
  // The wait: from the earliest request that was still open when the decision came, to the decision.
  const turnaround = await stats(
    s,
    Prisma.sql`SELECT 0 AS bucket, TIMESTAMPDIFF(SECOND, q.requested_at, q.decided_at) / 3600 AS x
      FROM (
        SELECT d.created_at AS decided_at,
          (SELECT MIN(r.created_at) FROM reviews r
            WHERE r.organization_id = ${org} AND r.issue_id = d.issue_id AND r.decision = 'requested'
              AND r.created_at < d.created_at
              AND NOT EXISTS (SELECT 1 FROM reviews e
                 WHERE e.organization_id = ${org} AND e.issue_id = d.issue_id AND e.decision <> 'requested'
                   AND e.created_at > r.created_at AND e.created_at < d.created_at)) AS requested_at
        FROM ${s.flow} f
        JOIN reviews d ON d.organization_id = ${org} AND d.issue_id = f.issue_id
          AND d.decision IN ('approved', 'changes_requested') AND ${inPeriod(Prisma.sql`d.created_at`, s)}
      ) q
      WHERE q.requested_at IS NOT NULL`,
  );
  const [pending] = await s.q<{ n: unknown }>(Prisma.sql`
    SELECT COUNT(DISTINCT r.issue_id) AS n
    FROM ${s.flow} f
    JOIN reviews r ON r.organization_id = ${org} AND r.issue_id = f.issue_id AND r.decision = 'requested'
    WHERE f.category IN ('in_review', 'testing')
      AND NOT EXISTS (SELECT 1 FROM reviews e
         WHERE e.organization_id = ${org} AND e.issue_id = r.issue_id AND e.decision <> 'requested' AND e.created_at > r.created_at)`);
  return {
    decisions: num(counts?.decisions),
    changes: num(counts?.changes),
    turnaround: turnaround.get('0') ?? null,
    pending: num(pending?.n),
  };
}

/** Blockers: raised and resolved in the range, open now, how long resolving took, and open ones by age. */
export async function blockers(s: ReportSession, raisedById?: string) {
  const org = s.organizationId;
  const byPerson = raisedById ? Prisma.sql`AND b.raised_by_id = ${raisedById}` : Prisma.empty;
  const [counts] = await s.q<{ raised: unknown; resolved: unknown; open: unknown }>(Prisma.sql`
    SELECT COALESCE(SUM(CASE WHEN ${inPeriod(Prisma.sql`b.raised_at`, s)} THEN 1 ELSE 0 END), 0) AS raised,
           COALESCE(SUM(CASE WHEN b.resolved_at IS NOT NULL AND ${inPeriod(Prisma.sql`b.resolved_at`, s)} THEN 1 ELSE 0 END), 0) AS resolved,
           COALESCE(SUM(CASE WHEN b.resolved_at IS NULL THEN 1 ELSE 0 END), 0) AS open
    FROM ${s.flow} f
    JOIN blockers b ON b.organization_id = ${org} AND b.issue_id = f.issue_id ${byPerson}`);
  const resolution = await stats(
    s,
    Prisma.sql`SELECT 0 AS bucket, TIMESTAMPDIFF(SECOND, b.raised_at, b.resolved_at) / 86400 AS x
      FROM ${s.flow} f
      JOIN blockers b ON b.organization_id = ${org} AND b.issue_id = f.issue_id ${byPerson}
      WHERE b.resolved_at IS NOT NULL AND b.resolved_at >= b.raised_at AND ${inPeriod(Prisma.sql`b.resolved_at`, s)}`,
  );
  const [age] = await s.q<Record<'b0' | 'b1' | 'b2' | 'b3' | 'b4', unknown>>(Prisma.sql`
    SELECT COALESCE(SUM(CASE WHEN t.a < 1 THEN 1 ELSE 0 END), 0) AS b0,
           COALESCE(SUM(CASE WHEN t.a >= 1 AND t.a < 4 THEN 1 ELSE 0 END), 0) AS b1,
           COALESCE(SUM(CASE WHEN t.a >= 4 AND t.a < 8 THEN 1 ELSE 0 END), 0) AS b2,
           COALESCE(SUM(CASE WHEN t.a >= 8 AND t.a < 15 THEN 1 ELSE 0 END), 0) AS b3,
           COALESCE(SUM(CASE WHEN t.a >= 15 THEN 1 ELSE 0 END), 0) AS b4
    FROM (
      SELECT TIMESTAMPDIFF(SECOND, b.raised_at, ${s.now}) / 86400 AS a
      FROM ${s.flow} f
      JOIN blockers b ON b.organization_id = ${org} AND b.issue_id = f.issue_id AND b.resolved_at IS NULL ${byPerson}
    ) t`);
  return {
    raised: num(counts?.raised),
    resolved: num(counts?.resolved),
    open: num(counts?.open),
    resolution: resolution.get('0') ?? null,
    ages: [num(age?.b0), num(age?.b1), num(age?.b2), num(age?.b3), num(age?.b4)],
  };
}

/** Open issues with a due date, how many are past it, and the oldest ones. Dates are the organization's. */
export async function overdue(s: ReportSession) {
  const org = s.organizationId;
  const [row] = await s.q<{ withDue: unknown; late: unknown }>(Prisma.sql`
    SELECT COUNT(*) AS withDue,
           COALESCE(SUM(CASE WHEN f.due_date < ${s.today} THEN 1 ELSE 0 END), 0) AS late
    FROM ${s.flow} f
    WHERE f.category <> 'done' AND f.due_date IS NOT NULL`);
  const list = await s.q<{ pkey: string; pname: string; num: unknown; title: string; due: string }>(Prisma.sql`
    SELECT p.project_key AS pkey, p.name AS pname, i.issue_number AS num, i.title AS title,
           DATE_FORMAT(f.due_date, '%Y-%m-%d') AS due
    FROM ${s.flow} f
    JOIN issues i ON i.id = f.issue_id AND i.organization_id = ${org}
    JOIN projects p ON p.id = i.project_id AND p.organization_id = ${org}
    WHERE f.category <> 'done' AND f.due_date < ${s.today}
    ORDER BY f.due_date ASC, p.project_key ASC, i.issue_number ASC
    LIMIT ${REPORT_OVERDUE_LIST_MAX}`);
  return {
    openWithDueDate: num(row?.withDue),
    count: num(row?.late),
    list: list.map((r) => ({ key: `${r.pkey}-${num(r.num)}`, title: r.title, project: { key: r.pkey, name: r.pname }, due: r.due })),
  };
}

/**
 * Estimate against logged time for issues completed in each period: only issues with an estimate
 * are compared, the others are counted apart. Logged time is every live work log on the issue.
 */
export async function estimates(s: ReportSession) {
  const org = s.organizationId;
  const rows = await s.q<{ idx: unknown; est_issues: unknown; est: unknown; est_mins: unknown; free_issues: unknown; free_mins: unknown }>(Prisma.sql`
    SELECT t.idx AS idx,
      COALESCE(SUM(t.has_est), 0) AS est_issues,
      COALESCE(SUM(CASE WHEN t.has_est = 1 THEN t.est ELSE 0 END), 0) AS est,
      COALESCE(SUM(CASE WHEN t.has_est = 1 THEN t.mins ELSE 0 END), 0) AS est_mins,
      COALESCE(SUM(1 - t.has_est), 0) AS free_issues,
      COALESCE(SUM(CASE WHEN t.has_est = 0 THEN t.mins ELSE 0 END), 0) AS free_mins
    FROM (
      SELECT p.idx AS idx,
        CASE WHEN f.estimate_hours IS NOT NULL AND f.estimate_hours > 0 THEN 1 ELSE 0 END AS has_est,
        COALESCE(f.estimate_hours, 0) AS est,
        (SELECT COALESCE(SUM(w.minutes), 0) FROM work_logs w
          WHERE w.organization_id = ${org} AND w.issue_id = f.issue_id AND w.deleted_at IS NULL) AS mins
      FROM ${s.flow} f
      JOIN ${s.per} p ON f.completed_at >= p.starts_at AND f.completed_at < p.ends_at
    ) t
    GROUP BY t.idx`);
  return new Map(
    rows.map((r) => [
      num(r.idx),
      {
        issues: num(r.est_issues),
        estimatedHours: num(r.est),
        loggedHours: num(r.est_mins) / 60,
        withoutEstimate: num(r.free_issues),
        withoutEstimateHours: num(r.free_mins) / 60,
      },
    ]),
  );
}

// ---------- Organization report ----------

export async function statusCounts(s: ReportSession) {
  const rows = await s.q<{ category: string; n: unknown }>(Prisma.sql`
    SELECT f.category AS category, COUNT(*) AS n FROM ${s.flow} f GROUP BY f.category`);
  return new Map(rows.map((r) => [r.category, num(r.n)]));
}

/** Open issues right now: how many, how many have an assignee, how many are late, in review, blocked. */
export async function openNow(s: ReportSession) {
  const org = s.organizationId;
  const [row] = await s.q<Record<'open' | 'owned' | 'withDue' | 'late' | 'inReview' | 'blocked', unknown>>(Prisma.sql`
    SELECT COUNT(*) AS open,
      COALESCE(SUM(CASE WHEN f.assignee_id IS NOT NULL THEN 1 ELSE 0 END), 0) AS owned,
      COALESCE(SUM(CASE WHEN f.due_date IS NOT NULL THEN 1 ELSE 0 END), 0) AS withDue,
      COALESCE(SUM(CASE WHEN f.due_date < ${s.today} THEN 1 ELSE 0 END), 0) AS late,
      COALESCE(SUM(CASE WHEN f.category = 'in_review' THEN 1 ELSE 0 END), 0) AS inReview,
      COALESCE(SUM(CASE WHEN EXISTS (SELECT 1 FROM blockers b
         WHERE b.organization_id = ${org} AND b.issue_id = f.issue_id AND b.resolved_at IS NULL) THEN 1 ELSE 0 END), 0) AS blocked
    FROM ${s.flow} f
    WHERE f.category <> 'done'`);
  const age = await stats(
    s,
    Prisma.sql`SELECT 0 AS bucket, TIMESTAMPDIFF(SECOND, f.created_at, ${s.now}) / 86400 AS x
      FROM ${s.flow} f WHERE f.category <> 'done'`,
  );
  return {
    open: num(row?.open),
    owned: num(row?.owned),
    withDue: num(row?.withDue),
    late: num(row?.late),
    inReview: num(row?.inReview),
    blocked: num(row?.blocked),
    age: age.get('0') ?? null,
  };
}

/** The same open-work figures for each project, and what was created and completed in the range. */
export async function byProject(s: ReportSession) {
  const org = s.organizationId;
  const rows = await s.q<Record<'project_id' | 'created' | 'completed' | 'open' | 'owned' | 'withDue' | 'late' | 'inReview' | 'blocked', unknown>>(Prisma.sql`
    SELECT f.project_id AS project_id,
      COALESCE(SUM(CASE WHEN ${inPeriod(Prisma.sql`f.created_at`, s)} THEN 1 ELSE 0 END), 0) AS created,
      COALESCE(SUM(CASE WHEN f.completed_at IS NOT NULL AND ${inPeriod(Prisma.sql`f.completed_at`, s)} THEN 1 ELSE 0 END), 0) AS completed,
      COALESCE(SUM(CASE WHEN f.category <> 'done' THEN 1 ELSE 0 END), 0) AS open,
      COALESCE(SUM(CASE WHEN f.category <> 'done' AND f.assignee_id IS NOT NULL THEN 1 ELSE 0 END), 0) AS owned,
      COALESCE(SUM(CASE WHEN f.category <> 'done' AND f.due_date IS NOT NULL THEN 1 ELSE 0 END), 0) AS withDue,
      COALESCE(SUM(CASE WHEN f.category <> 'done' AND f.due_date < ${s.today} THEN 1 ELSE 0 END), 0) AS late,
      COALESCE(SUM(CASE WHEN f.category = 'in_review' THEN 1 ELSE 0 END), 0) AS inReview,
      COALESCE(SUM(CASE WHEN f.category <> 'done' AND EXISTS (SELECT 1 FROM blockers b
         WHERE b.organization_id = ${org} AND b.issue_id = f.issue_id AND b.resolved_at IS NULL) THEN 1 ELSE 0 END), 0) AS blocked
    FROM ${s.flow} f
    GROUP BY f.project_id`);
  const age = await stats(
    s,
    Prisma.sql`SELECT f.project_id AS bucket, TIMESTAMPDIFF(SECOND, f.created_at, ${s.now}) / 86400 AS x
      FROM ${s.flow} f WHERE f.category <> 'done'`,
  );
  return rows.map((r) => ({
    projectId: String(r.project_id),
    created: num(r.created),
    completed: num(r.completed),
    open: num(r.open),
    owned: num(r.owned),
    withDue: num(r.withDue),
    late: num(r.late),
    inReview: num(r.inReview),
    blocked: num(r.blocked),
    age: age.get(String(r.project_id)) ?? null,
  }));
}

// ---------- My report: only the caller's own rows ----------

/** Hours the caller logged, per period, on issues they may see. Their own logs only. */
export async function myTimeLogged(s: ReportSession, memberId: string) {
  const rows = await s.q<{ idx: unknown; minutes: unknown }>(Prisma.sql`
    SELECT p.idx AS idx, COALESCE(SUM(w.minutes), 0) AS minutes
    FROM ${s.flow} f
    JOIN work_logs w ON w.organization_id = ${s.organizationId} AND w.issue_id = f.issue_id
      AND w.member_id = ${memberId} AND w.deleted_at IS NULL
    JOIN ${s.per} p ON w.work_date >= p.from_day AND w.work_date <= p.to_day
    GROUP BY p.idx`);
  return new Map(rows.map((r) => [num(r.idx), num(r.minutes) / 60]));
}

/** Review requests the caller made in the range, what became of each, and how long the answers took. */
export async function myReviewRequests(s: ReportSession, userId: string) {
  const org = s.organizationId;
  const request = Prisma.sql`
    FROM ${s.flow} f
    JOIN reviews r ON r.organization_id = ${org} AND r.issue_id = f.issue_id AND r.decision = 'requested'
      AND r.requested_by_id = ${userId} AND ${inPeriod(Prisma.sql`r.created_at`, s)}`;
  const [row] = await s.q<{ requested: unknown; answered: unknown; changes: unknown; pending: unknown }>(Prisma.sql`
    SELECT COUNT(*) AS requested,
      COALESCE(SUM(CASE WHEN t.outcome IS NOT NULL THEN 1 ELSE 0 END), 0) AS answered,
      COALESCE(SUM(CASE WHEN t.outcome = 'changes_requested' THEN 1 ELSE 0 END), 0) AS changes,
      COALESCE(SUM(CASE WHEN t.outcome IS NULL THEN 1 ELSE 0 END), 0) AS pending
    FROM (
      SELECT (SELECT e.decision FROM reviews e
               WHERE e.organization_id = ${org} AND e.issue_id = r.issue_id AND e.decision <> 'requested'
                 AND e.created_at > r.created_at ORDER BY e.created_at ASC LIMIT 1) AS outcome
      ${request}
    ) t`);
  const turnaround = await stats(
    s,
    Prisma.sql`SELECT 0 AS bucket, TIMESTAMPDIFF(SECOND, t.asked_at, t.answered_at) / 3600 AS x
      FROM (
        SELECT r.created_at AS asked_at,
          (SELECT MIN(e.created_at) FROM reviews e
            WHERE e.organization_id = ${org} AND e.issue_id = r.issue_id AND e.decision <> 'requested'
              AND e.created_at > r.created_at) AS answered_at
        ${request}
      ) t
      WHERE t.answered_at IS NOT NULL`,
  );
  return {
    requested: num(row?.requested),
    answered: num(row?.answered),
    changes: num(row?.changes),
    pending: num(row?.pending),
    turnaround: turnaround.get('0') ?? null,
  };
}
