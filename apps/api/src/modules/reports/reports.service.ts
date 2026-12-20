import type { Prisma } from '@prisma/client';
import {
  REPORT_MIN_GROUP,
  customFieldIdOf,
  defaultRange,
  isEmptyFilter,
  makeRate,
  makeStat,
  maskToWorkingDays,
  parseFilterJson,
  rangeProblem,
  reportPeriods,
  reportSpanDays,
  scopeFor,
  specFor,
  teamDailyCapacity,
  todayIn,
  zonedDayStart,
  can,
  type AgeBucket,
  type CapacityEntry,
  type FilterGroup,
  type FilterNode,
  type FlowDto,
  type FlowPoint,
  type MyReportDto,
  type MyReportQuery,
  type OrganizationReportDto,
  type OrganizationReportQuery,
  type OrgProjectRow,
  type ProjectReportDto,
  type ReportMetaDto,
  type ReportPeriod,
  type ReportScopesDto,
  type ScopedReportQuery,
  type Stat,
  type TeamReportDto,
} from '@work/shared';
import { AppError } from '../../lib/errors';
import { prisma } from '../../lib/prisma';
import type { OrgContext } from '../../middleware/organization';
import { dateOf, isoOf, listHolidaysForMember } from '../holidays/holidays.repository';
import { resolveFilter } from '../issue-filter/issue-filter.service';
import * as filterRepo from '../issue-filter/issue-filter.repository';
import { visibleTo as visibleIssuesTo } from '../issues/issues.service';
import * as projectsRepo from '../projects/projects.repository';
import { visibleTo as visibleProjectsTo } from '../projects/projects.service';
import { isLeadOf } from '../teams/teams.repository';
import { listApprovedForMembers } from '../time-off/time-off.repository';
import { listCapacity } from '../workload/workload.repository';
import * as sql from './reports.sql';

const forbidden = (message = 'You do not have permission to do this') =>
  new AppError(403, 'FORBIDDEN', message);

const nextDay = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

// ---------- The question: range, periods, filter ----------

type Common = {
  from: string;
  to: string;
  groupBy: 'week' | 'month';
  filter?: unknown;
};

/** An invalid filter in a report is a 422 (the issue list answers 400); the messages are the same. */
function unprocessable(err: unknown): never {
  if (err instanceof AppError && err.code === 'INVALID_FILTER') {
    throw new AppError(422, 'INVALID_FILTER', err.message, err.errors);
  }
  throw err;
}

/**
 * A condition on a person (assignee, reporter, reviewer, or a person custom field) would turn an
 * organization, project or team report into a report about one person, so those reports refuse
 * it. "My report" is the caller's own and takes any filter.
 */
function mentionsPeople(
  node: FilterNode,
  custom: ReadonlyMap<string, { id: string; name: string; type: string }>,
): boolean {
  if (node.type === 'group') return node.children.some((c) => mentionsPeople(c, custom));
  const found = specFor(node.field, custom as never);
  if ('spec' in found && found.spec.picker === 'person') return true;
  const customId = customFieldIdOf(node.field);
  return customId !== null && custom.get(customId)?.type === 'person';
}

async function reportFilter(
  ctx: OrgContext,
  raw: unknown,
  allowPeople: boolean,
): Promise<Prisma.IssueWhereInput | null> {
  const parsed = parseFilterJson(raw);
  if (!parsed.ok) {
    return unprocessable(
      new AppError(400, 'INVALID_FILTER', parsed.problems[0]?.message ?? 'The filter is not valid', {
        filter: parsed.problems.map((p) => p.message),
      }),
    );
  }
  if (isEmptyFilter(parsed.tree as FilterGroup)) return null;
  if (!allowPeople) {
    const custom = await filterRepo.customFieldMap(ctx.organization.id);
    if (mentionsPeople(parsed.tree, custom)) {
      const message =
        'Reports are about work, not people: this report cannot be filtered by assignee, reporter, reviewer or a person field';
      throw new AppError(422, 'REPORT_FILTER_PERSON', message, { filter: [message] });
    }
  }
  try {
    return await resolveFilter(ctx, raw);
  } catch (err) {
    return unprocessable(err);
  }
}

function rangeOf(ctx: OrgContext, query: { from?: string; to?: string; groupBy: 'week' | 'month' }) {
  const timezone = ctx.organization.timezone;
  const today = todayIn(timezone);
  const { from, to } = defaultRange(today, query.from, query.to);
  const problem = rangeProblem(from, to);
  if (problem) throw new AppError(422, 'VALIDATION_FAILED', problem, { to: [problem] });
  const periods = reportPeriods(from, to, query.groupBy);
  return { timezone, today, from, to, groupBy: query.groupBy, periods };
}

type Range = ReturnType<typeof rangeOf>;

function meta(ctx: OrgContext, range: Range, filtered: boolean): ReportMetaDto {
  return {
    range: {
      from: range.from,
      to: range.to,
      groupBy: range.groupBy,
      timezone: range.timezone,
      today: range.today,
      days: reportSpanDays(range.from, range.to),
      periods: range.periods,
    },
    partialView: ctx.membership.role !== 'owner' && ctx.membership.role !== 'admin',
    filtered,
    minGroup: REPORT_MIN_GROUP,
  };
}

/** The issues a report is about, before any date. Visibility comes first and is never widened. */
function baseWhere(
  ctx: OrgContext,
  scope: { projectId?: string; teamId?: string },
  filter: Prisma.IssueWhereInput | null,
): Prisma.IssueWhereInput {
  return {
    AND: [
      { organizationId: ctx.organization.id },
      visibleIssuesTo(ctx),
      { mergedIntoId: null },
      // The same rule as the issue list: archived projects only when one is asked for by id.
      scope.projectId ? { projectId: scope.projectId } : { project: { archivedAt: null } },
      ...(scope.teamId ? [{ project: { teams: { some: { teamId: scope.teamId } } } }] : []),
      ...(filter ? [filter] : []),
    ],
  };
}

function open(ctx: OrgContext, range: Range, where: Prisma.IssueWhereInput): sql.OpenReport {
  const periods: sql.PeriodRow[] = range.periods.map((p, idx) => ({
    idx,
    from: p.from,
    to: p.to,
    startsAt: zonedDayStart(p.from, range.timezone),
    endsAt: zonedDayStart(nextDay(p.to), range.timezone),
  }));
  return {
    organizationId: ctx.organization.id,
    where,
    periods,
    start: zonedDayStart(range.from, range.timezone),
    end: zonedDayStart(nextDay(range.to), range.timezone),
    now: new Date(),
    today: dateOf(range.today),
  };
}

const statOf = (row: sql.StatRow | null | undefined, minGroup = REPORT_MIN_GROUP): Stat =>
  row ? makeStat(row.n, row, minGroup) : makeStat(0, { mean: null, median: null, p85: null }, minGroup);

const AGE_LABELS: Pick<AgeBucket, 'label' | 'minDays' | 'maxDays'>[] = [
  { label: 'Under 1 day', minDays: 0, maxDays: 1 },
  { label: '1 to 3 days', minDays: 1, maxDays: 4 },
  { label: '4 to 7 days', minDays: 4, maxDays: 8 },
  { label: '8 to 14 days', minDays: 8, maxDays: 15 },
  { label: '15 days or more', minDays: 15, maxDays: null },
];

// ---------- The flow measures (project and team reports) ----------

async function flow(s: sql.ReportSession, periods: ReportPeriod[]): Promise<FlowDto> {
  const created = await sql.countsByPeriod(s, 'created');
  const completed = await sql.countsByPeriod(s, 'completed');
  const base = await sql.baselines(s);
  const cycle = await sql.cycleTime(s);
  const gaps = await sql.flowGaps(s);
  const rev = await sql.reviews(s);
  const blk = await sql.blockers(s);
  const od = await sql.overdue(s);
  const est = await sql.estimates(s);

  let cumulativeCreated = base.created;
  let cumulativeCompleted = base.completed;
  let totalCreated = 0;
  let totalCompleted = 0;
  const series: FlowPoint[] = periods.map((p, idx) => {
    const c = created.get(idx) ?? 0;
    const d = completed.get(idx) ?? 0;
    cumulativeCreated += c;
    cumulativeCompleted += d;
    totalCreated += c;
    totalCompleted += d;
    return {
      key: p.key,
      label: p.label,
      from: p.from,
      to: p.to,
      partial: p.partial,
      created: c,
      completed: d,
      scopeChange: c - d,
      cumulativeCreated,
      cumulativeCompleted,
      cycleTimeDays: statOf(cycle.byPeriod.get(String(idx))),
    };
  });

  let estIssues = 0;
  let estHours = 0;
  let loggedHours = 0;
  let freeIssues = 0;
  let freeHours = 0;
  const estSeries = periods.map((p, idx) => {
    const e = est.get(idx);
    estIssues += e?.issues ?? 0;
    estHours += e?.estimatedHours ?? 0;
    loggedHours += e?.loggedHours ?? 0;
    freeIssues += e?.withoutEstimate ?? 0;
    freeHours += e?.withoutEstimateHours ?? 0;
    return {
      key: p.key,
      label: p.label,
      issues: e?.issues ?? 0,
      estimatedHours: round2(e?.estimatedHours ?? 0),
      loggedHours: round2(e?.loggedHours ?? 0),
      ratioPercent: ratio(e?.loggedHours ?? 0, e?.estimatedHours ?? 0, e?.issues ?? 0),
    };
  });

  return {
    series,
    totals: { created: totalCreated, completed: totalCompleted },
    cycleTime: statOf(cycle.overall),
    cycleTimeMissing: gaps.missing,
    completionUnknown: gaps.unknown,
    review: {
      decisions: rev.decisions,
      changesRequested: rev.changes,
      changesRequestedRate: makeRate(rev.changes, rev.decisions),
      turnaroundHours: statOf(rev.turnaround),
      pendingRequests: rev.pending,
    },
    blockers: {
      raised: blk.raised,
      resolved: blk.resolved,
      open: blk.open,
      resolutionDays: statOf(blk.resolution),
      openByAge: AGE_LABELS.map((b, i) => ({ ...b, count: blk.ages[i] ?? 0 })),
    },
    overdue: {
      count: od.count,
      openWithDueDate: od.openWithDueDate,
      rate: makeRate(od.count, od.openWithDueDate),
      issues: od.list.map((o) => ({
        key: o.key,
        title: o.title,
        project: o.project,
        dueDate: o.due,
        daysOverdue: Math.max(0, reportSpanDays(o.due, isoOf(s.today)) - 1),
      })),
      truncated: od.count > od.list.length,
    },
    estimate: {
      issues: estIssues,
      estimatedHours: round2(estHours),
      loggedHours: round2(loggedHours),
      ratioPercent: ratio(loggedHours, estHours, estIssues),
      withoutEstimate: { issues: freeIssues, loggedHours: round2(freeHours) },
      series: estSeries,
    },
  };
}

const round2 = (n: number) => Math.round(n * 100) / 100;
/** Logged as a percent of estimated, over issues that had an estimate. Null for a small group. */
const ratio = (logged: number, estimated: number, issues: number) =>
  issues < REPORT_MIN_GROUP || estimated <= 0 ? null : Math.round((logged / estimated) * 1000) / 10;

// ---------- Organization report ----------

export async function organizationReport(ctx: OrgContext, query: OrganizationReportQuery): Promise<OrganizationReportDto> {
  const { organization } = ctx;
  const range = rangeOf(ctx, query);
  const filter = await reportFilter(ctx, query.filter, false);

  // A project or team chosen as scope must be one the caller may see; otherwise it is not found.
  let project: OrganizationReportDto['scope']['project'] = null;
  if (query.projectId) {
    const p = await projectsRepo.findVisible(organization.id, query.projectId, visibleProjectsTo(ctx));
    if (!p) throw new AppError(404, 'PROJECT_NOT_FOUND', 'Project not found');
    project = { id: p.id, key: p.key, name: p.name };
  }
  let team: OrganizationReportDto['scope']['team'] = null;
  if (query.teamId) {
    const t = await prisma.team.findFirst({ where: { id: query.teamId, organizationId: organization.id }, select: { id: true, name: true } });
    if (!t) throw new AppError(404, 'TEAM_NOT_FOUND', 'Team not found');
    team = t;
  }

  const where = baseWhere(ctx, { projectId: query.projectId, teamId: query.teamId }, filter);
  const data = await sql.withReportData(open(ctx, range, where), async (s) => {
    const created = await sql.countsByPeriod(s, 'created');
    const completed = await sql.countsByPeriod(s, 'completed');
    const statuses = await sql.statusCounts(s);
    const now = await sql.openNow(s);
    const projects = await sql.byProject(s);
    return { created, completed, statuses, now, projects };
  });

  const names = new Map(
    (
      await prisma.project.findMany({
        where: { organizationId: organization.id, id: { in: data.projects.map((p) => p.projectId) } },
        select: { id: true, key: true, name: true },
      })
    ).map((p) => [p.id, p]),
  );

  let totalCreated = 0;
  let totalCompleted = 0;
  const series = range.periods.map((p, idx) => {
    const c = data.created.get(idx) ?? 0;
    const d = data.completed.get(idx) ?? 0;
    totalCreated += c;
    totalCompleted += d;
    return { key: p.key, label: p.label, from: p.from, to: p.to, partial: p.partial, created: c, completed: d, scopeChange: c - d };
  });

  const rows: OrgProjectRow[] = data.projects
    .flatMap((r) => {
      const p = names.get(r.projectId);
      return p
        ? [
            {
              id: p.id,
              key: p.key,
              name: p.name,
              created: r.created,
              completed: r.completed,
              open: r.open,
              inReview: r.inReview,
              blocked: r.blocked,
              withOwner: makeRate(r.owned, r.open),
              overdue: makeRate(r.late, r.withDue),
              averageAgeDays: statOf(r.age),
            },
          ]
        : [];
    })
    // Alphabetical by key: a table of projects, never ordered by a figure.
    .sort((a, b) => a.key.localeCompare(b.key));

  const order = ['backlog', 'todo', 'in_progress', 'in_review', 'testing', 'done'];
  return {
    ...meta(ctx, range, filter !== null),
    scope: { project, team },
    series,
    totals: { created: totalCreated, completed: totalCompleted },
    open: {
      count: data.now.open,
      withOwner: makeRate(data.now.owned, data.now.open),
      overdue: makeRate(data.now.late, data.now.withDue),
      averageAgeDays: statOf(data.now.age),
      inReview: data.now.inReview,
      blocked: data.now.blocked,
    },
    statuses: order.map((category) => ({ category, count: data.statuses.get(category) ?? 0 })),
    projects: rows,
  };
}

// ---------- Project report ----------

async function loadProject(ctx: OrgContext, projectId: string) {
  const p = await projectsRepo.findVisible(ctx.organization.id, projectId, visibleProjectsTo(ctx));
  // A private project the caller cannot open looks exactly like one that does not exist.
  if (!p) throw new AppError(404, 'PROJECT_NOT_FOUND', 'Project not found');
  return p;
}

export async function projectReport(ctx: OrgContext, projectId: string, query: ScopedReportQuery): Promise<ProjectReportDto> {
  const project = await loadProject(ctx, projectId);
  const range = rangeOf(ctx, query);
  const filter = await reportFilter(ctx, query.filter, false);
  const where = baseWhere(ctx, { projectId: project.id }, filter);
  const result = await sql.withReportData(open(ctx, range, where), (s) => flow(s, range.periods));
  return {
    ...meta(ctx, range, filter !== null),
    project: { id: project.id, key: project.key, name: project.name, archived: project.archivedAt !== null },
    flow: result,
  };
}

// ---------- Team report ----------

async function loadTeam(ctx: OrgContext, teamId: string) {
  const { organization, membership } = ctx;
  const team = await prisma.team.findFirst({
    where: { id: teamId, organizationId: organization.id },
    select: { id: true, name: true },
  });
  if (!team) throw new AppError(404, 'TEAM_NOT_FOUND', 'Team not found');
  const scope = scopeFor(membership.role, 'reports.team');
  if (!scope) throw forbidden();
  // A team lead reports on the teams they lead, nobody else's.
  if (scope === 'team' && !(await isLeadOf(organization.id, team.id, membership.id))) throw forbidden();
  return team;
}

/**
 * Capacity against planned work for the team, per day. Hours come from Phase 10's own
 * calculation (`teamDailyCapacity` runs `computeWorkload` for each person and day). Planned work
 * is summed per due date by the database (a GROUP BY, not rows): open, estimated work with no
 * open subtasks, assigned to people in the team, that the caller may see. Nobody is listed.
 */
async function teamCapacity(
  ctx: OrgContext,
  team: { id: string; name: string },
  range: Range,
  filter: Prisma.IssueWhereInput | null,
) {
  const { organization } = ctx;
  const members = await prisma.teamMember.findMany({
    where: { organizationId: organization.id, teamId: team.id, member: { role: { not: 'viewer' } } },
    select: { memberId: true },
  });
  const ids = members.map((m) => m.memberId);
  const from = dateOf(range.from);
  const to = dateOf(range.to);

  const [capacity, leave, holidays] = await Promise.all([
    ids.length ? listCapacity(organization.id, ids, to) : [],
    ids.length ? listApprovedForMembers(organization.id, ids, from, to) : [],
    Promise.all(ids.map((id) => listHolidaysForMember(organization.id, id, from, to))),
  ]);

  const openWork: Prisma.IssueWhereInput[] = [
    { organizationId: organization.id },
    visibleIssuesTo(ctx),
    { mergedIntoId: null, project: { archivedAt: null }, assigneeId: { in: ids } },
    { status: { category: { not: 'done' } } },
    // The work sits in the open children, as in Phase 10, so a parent never counts twice.
    { subtasks: { none: { deletedAt: null, mergedIntoId: null, status: { category: { not: 'done' } } } } },
    ...(filter ? [filter] : []),
  ];
  const estimated: Prisma.IssueWhereInput = { estimateHours: { gt: 0 } };
  const [grouped, unestimated, late] =
    ids.length === 0
      ? [[], 0, { _count: { _all: 0 }, _sum: { estimateHours: null } }]
      : await Promise.all([
          prisma.issue.groupBy({
            by: ['dueDate'],
            where: { AND: [...openWork, estimated, { dueDate: { gte: from, lte: to } }] },
            _sum: { estimateHours: true },
            _count: { _all: true },
          }),
          prisma.issue.count({
            where: {
              AND: [...openWork, { OR: [{ estimateHours: null }, { estimateHours: 0 }] }, { dueDate: { gte: from, lte: to } }],
            },
          }),
          prisma.issue.aggregate({
            where: { AND: [...openWork, { dueDate: { lt: from } }] },
            _count: { _all: true },
            _sum: { estimateHours: true },
          }),
        ]);

  const plannedByDay = new Map<string, { hours: number; issues: number }>();
  for (const g of grouped) {
    if (g.dueDate) plannedByDay.set(isoOf(g.dueDate), { hours: Number(g._sum.estimateHours ?? 0), issues: g._count._all });
  }

  const toEntry = (c: (typeof capacity)[number]): CapacityEntry => ({
    effectiveFrom: isoOf(c.effectiveFrom),
    hoursPerWeek: c.hoursPerWeek.toNumber(),
    workingDays: maskToWorkingDays(c.workingDays),
  });
  const computed = teamDailyCapacity({
    from: range.from,
    to: range.to,
    plannedByDay,
    members: ids.map((id, i) => ({
      capacity: capacity.filter((c) => c.memberId === id).map(toEntry),
      holidays: (holidays[i] ?? []).map((h) => ({ date: isoOf(h.date), halfDay: h.halfDay })),
      leave: leave
        .filter((l) => l.memberId === id)
        .map((l) => ({ startDate: isoOf(l.startDate), endDate: isoOf(l.endDate), halfDay: l.halfDay })),
    })),
  });
  return {
    team: { id: team.id, name: team.name },
    people: ids.length,
    ...computed,
    unestimatedDue: unestimated,
    overdue: { issues: late._count._all, estimatedHours: round2(Number(late._sum.estimateHours ?? 0)) },
  };
}

export async function teamReport(ctx: OrgContext, teamId: string, query: ScopedReportQuery): Promise<TeamReportDto> {
  const team = await loadTeam(ctx, teamId);
  const range = rangeOf(ctx, query);
  const filter = await reportFilter(ctx, query.filter, false);
  const where = baseWhere(ctx, { teamId: team.id }, filter);
  const result = await sql.withReportData(open(ctx, range, where), (s) => flow(s, range.periods));
  const capacity = await teamCapacity(ctx, team, range, filter);
  return { ...meta(ctx, range, filter !== null), team: { id: team.id, name: team.name }, flow: result, capacity };
}

// ---------- My report ----------

/**
 * Only the caller's own numbers. Every query below is tied to the caller's member or user id by
 * the service, never by a parameter, and the answer has no field that could hold anyone else.
 * The small-group rule is off here: a person's own figures are theirs to see.
 */
export async function myReport(ctx: OrgContext, query: MyReportQuery): Promise<MyReportDto> {
  const { membership, user } = ctx;
  if (query.memberId !== undefined && query.memberId !== membership.id) {
    // The same answer for a colleague, a stranger and an id that does not exist.
    throw new AppError(403, 'REPORT_OWN_ONLY', 'You can only open your own report');
  }
  const range = rangeOf(ctx, query);
  const filter = await reportFilter(ctx, query.filter, true);
  if (query.projectId) await loadProject(ctx, query.projectId);
  const where = baseWhere(ctx, { projectId: query.projectId }, filter);

  const data = await sql.withReportData(open(ctx, range, where), async (s) => {
    const completed = await sql.countsByPeriod(s, 'completed', membership.id);
    const minutes = await sql.myTimeLogged(s, membership.id);
    const requests = await sql.myReviewRequests(s, user.id);
    const blockers = await sql.blockers(s, membership.id);
    return { completed, minutes, requests, blockers };
  });

  let completedTotal = 0;
  let hoursTotal = 0;
  const completedSeries = range.periods.map((p, idx) => {
    const count = data.completed.get(idx) ?? 0;
    completedTotal += count;
    return { key: p.key, label: p.label, from: p.from, to: p.to, count };
  });
  const hoursSeries = range.periods.map((p, idx) => {
    const hours = round2(data.minutes.get(idx) ?? 0);
    hoursTotal += hours;
    return { key: p.key, label: p.label, from: p.from, to: p.to, hours };
  });
  return {
    ...meta(ctx, range, filter !== null),
    completed: { total: completedTotal, series: completedSeries },
    timeLogged: { totalHours: round2(hoursTotal), series: hoursSeries },
    reviewRequests: {
      requested: data.requests.requested,
      answered: data.requests.answered,
      changesRequested: data.requests.changes,
      pending: data.requests.pending,
      turnaroundHours: statOf(data.requests.turnaround, 1),
    },
    blockersRaised: {
      raised: data.blockers.raised,
      resolved: data.blockers.resolved,
      open: data.blockers.open,
      resolutionDays: statOf(data.blockers.resolution, 1),
    },
  };
}

// ---------- What a screen may offer ----------

export async function scopes(ctx: OrgContext): Promise<ReportScopesDto> {
  const { organization, membership } = ctx;
  const teamScope = scopeFor(membership.role, 'reports.team');
  const [projects, teams] = await Promise.all([
    prisma.project.findMany({
      where: { AND: [{ organizationId: organization.id, archivedAt: null }, visibleProjectsTo(ctx)] },
      select: { id: true, key: true, name: true },
      orderBy: [{ key: 'asc' }, { id: 'asc' }],
      take: 200,
    }),
    teamScope
      ? prisma.team.findMany({
          where: {
            organizationId: organization.id,
            ...(teamScope === 'team' ? { members: { some: { memberId: membership.id, role: 'lead' } } } : {}),
          },
          select: { id: true, name: true, _count: { select: { members: true } } },
          orderBy: [{ name: 'asc' }, { id: 'asc' }],
          take: 200,
        })
      : [],
  ]);
  return {
    canOrganization: can(membership.role, 'reports.organization'),
    canTeam: teamScope !== null,
    projects,
    teams: teams.map((t) => ({ id: t.id, name: t.name, people: t._count.members })),
  };
}
