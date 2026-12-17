import type {
  AssignCheckDto,
  AssignCheckQuery,
  BulkAssignCheckDto,
  BulkAssignCheckInput,
  BulkAssignWeekDto,
  CapacityEntry,
  WorkloadDto,
  WorkloadIssue,
  WorkloadIssueDto,
  WorkloadPersonDto,
  WorkloadQuery,
  WorkloadResult,
} from '@work/shared';
import {
  combineWorkloads,
  computeWorkload,
  currentAnchor,
  issueKey,
  maskToWorkingDays,
  periodFor,
  projectAssignment,
  scopeFor,
} from '@work/shared';
import { AppError, fieldError } from '../../lib/errors';
import type { OrgContext } from '../../middleware/organization';
import { dateOf, isoOf, listHolidaysForMember } from '../holidays/holidays.repository';
import { listApprovedForMembers } from '../time-off/time-off.repository';
import * as repo from './workload.repository';

type Viewer = { role: string; membershipId: string };
type Scope = 'all' | 'project' | 'team' | 'self';

/** An issue as the calculation sees it, with what the screen shows riding along. */
type Work = WorkloadIssue & { dto: WorkloadIssueDto };

const viewerOf = (ctx: OrgContext): Viewer => ({
  role: ctx.membership.role,
  membershipId: ctx.membership.id,
});

/** Who the caller may see, and which people they could hand work to. */
async function reach(ctx: OrgContext) {
  const { organization, membership } = ctx;
  const scope = scopeFor(membership.role, 'workload.view') as Scope | null;
  if (!scope) throw new AppError(403, 'FORBIDDEN', 'You do not have permission to do this');

  let ids: string[];
  let teams: Awaited<ReturnType<typeof repo.listAllTeams>> = [];
  if (scope === 'all') {
    ids = (await repo.listWorkers(organization.id)).map((m) => m.id);
    teams = await repo.listAllTeams(organization.id);
  } else if (scope === 'team') {
    teams = await repo.listLedTeams(organization.id, membership.id);
    ids = [membership.id, ...teams.flatMap((t) => t.members.map((m) => m.memberId))];
  } else if (scope === 'project') {
    ids = [membership.id, ...(await repo.projectPeopleIds(organization.id, membership.id))];
  } else {
    ids = [membership.id];
  }
  // Viewers hold no work, and a stray id from another tenant never gets this far: every query
  // below filters on the organization too.
  const people = await repo.listWorkers(organization.id, [...new Set(ids)]);
  return { scope, people, teams };
}

type Loaded = {
  from: string;
  to: string;
  results: Map<string, WorkloadResult<Work>>;
};

/** Runs the pure calculation for each person. All the reading happens here. */
async function load(
  ctx: OrgContext,
  memberIds: string[],
  period: { from: string; to: string },
  exclude?: { issueId: string },
): Promise<Loaded> {
  const { organization } = ctx;
  const from = dateOf(period.from);
  const to = dateOf(period.to);
  const [capacity, leave, issues, holidays] = await Promise.all([
    repo.listCapacity(organization.id, memberIds, to),
    listApprovedForMembers(organization.id, memberIds, from, to),
    repo.listOpenIssues(organization.id, memberIds, to, viewerOf(ctx)),
    // The one rule for which holidays apply to a person lives in listHolidaysForMember.
    Promise.all(memberIds.map((id) => listHolidaysForMember(organization.id, id, from, to))),
  ]);
  const parents = await repo.parentsWithOpenChildren(
    organization.id,
    issues.map((i) => i.id),
  );
  const scope = scopeFor(ctx.membership.role, 'issues.assign');
  const canReassign = scope === 'all' || scope === 'team' || scope === 'project';

  const results = new Map<string, WorkloadResult<Work>>();
  memberIds.forEach((memberId, index) => {
    const entries: CapacityEntry[] = capacity
      .filter((c) => c.memberId === memberId)
      .map((c) => ({
        effectiveFrom: isoOf(c.effectiveFrom),
        hoursPerWeek: c.hoursPerWeek.toNumber(),
        workingDays: maskToWorkingDays(c.workingDays),
      }));
    const work: Work[] = issues
      .filter((i) => i.assigneeId === memberId && i.id !== exclude?.issueId)
      .map((i) => ({
        id: i.id,
        estimateHours: i.estimateHours ? i.estimateHours.toNumber() : null,
        dueDate: i.dueDate ? isoOf(i.dueDate) : null,
        done: false,
        hasOpenChildren: parents.has(i.id),
        dto: {
          id: i.id,
          key: issueKey(i.project.key, i.number),
          title: i.title,
          dueDate: i.dueDate ? isoOf(i.dueDate) : null,
          estimateHours: i.estimateHours ? i.estimateHours.toNumber() : null,
          priority: i.priority,
          project: i.project,
          canReassign,
        },
      }));
    results.set(
      memberId,
      computeWorkload<Work>({
        from: period.from,
        to: period.to,
        capacity: entries,
        holidays: (holidays[index] ?? []).map((h) => ({ date: isoOf(h.date), halfDay: h.halfDay })),
        leave: leave
          .filter((l) => l.memberId === memberId)
          .map((l) => ({
            startDate: isoOf(l.startDate),
            endDate: isoOf(l.endDate),
            halfDay: l.halfDay,
          })),
        issues: work,
      }),
    );
  });
  return { ...period, results };
}

const dtos = (list: Work[]) => list.map((w) => w.dto);

export async function get(ctx: OrgContext, query: WorkloadQuery): Promise<WorkloadDto> {
  const { organization, membership } = ctx;
  const { scope, people, teams } = await reach(ctx);
  const today = currentAnchor(organization.timezone);
  const period = periodFor(query.range, query.date ?? today);
  const ids = people.map((p) => p.id);
  const { results } = ids.length
    ? await load(ctx, ids, period)
    : { results: new Map<string, WorkloadResult<Work>>() };
  const links = ids.length ? await repo.listTeamLinks(organization.id, ids) : [];

  // Alphabetical, on purpose: this screen balances work, it never ranks people.
  const out: WorkloadPersonDto[] = people.map((p) => {
    const r = results.get(p.id)!;
    return {
      member: { id: p.id, name: p.user.name, role: p.role },
      teamIds: links.filter((l) => l.memberId === p.id).map((l) => l.teamId),
      scheduledHours: r.scheduledHours,
      holidayHours: r.holidayHours,
      leaveHours: r.leaveHours,
      availableHours: r.availableHours,
      remainingHours: r.remainingHours,
      utilization: r.utilization,
      label: r.label,
      counted: dtos(r.counted),
      unestimated: dtos(r.unestimated),
      noDueDate: dtos(r.noDueDate),
      overdue: dtos(r.overdue),
      withOpenChildren: dtos(r.withOpenChildren),
    };
  });

  const teamRows = teams.map((t) => {
    const memberIds = t.members.map((m) => m.memberId).filter((id) => results.has(id));
    const combined = combineWorkloads(memberIds.map((id) => results.get(id)!));
    return { team: { id: t.id, name: t.name }, memberIds, ...combined };
  });

  const assignScope = scopeFor(membership.role, 'issues.assign');
  const assignees =
    assignScope === 'all' || assignScope === 'team' || assignScope === 'project'
      ? people.map((p) => ({ id: p.id, name: p.user.name }))
      : [];

  return {
    range: query.range,
    from: period.from,
    to: period.to,
    today,
    scope,
    partialView: membership.role !== 'owner' && membership.role !== 'admin',
    people: out,
    teams: teamRows,
    assignees,
  };
}

/** Whether the caller may see this person's hours and percentages, not just the band. */
async function seesDetail(ctx: OrgContext, memberId: string): Promise<boolean> {
  if (memberId === ctx.membership.id) return true;
  const { people } = await reach(ctx).catch(() => ({ people: [] as { id: string }[] }));
  return people.some((p) => p.id === memberId);
}

/**
 * The capacity check for assigning. It reads and warns; it never refuses, and the assign flow
 * saves whatever the caller decides. The period is the week of the issue's due date, or this
 * week when it has none.
 *
 * A caller who may not see the assignee's workload gets the band only, without hours or percentages.
 */
export async function checkAssignCapacity(
  ctx: OrgContext,
  query: AssignCheckQuery,
): Promise<AssignCheckDto> {
  const { organization, membership } = ctx;
  if (!scopeFor(membership.role, 'issues.assign')) {
    throw new AppError(403, 'FORBIDDEN', 'You do not have permission to do this');
  }
  const member = await repo.findWorker(organization.id, query.assigneeId);
  if (!member) {
    throw fieldError(422, 'VALIDATION_FAILED', 'assigneeId', 'Choose someone from this workspace');
  }

  const issue = query.issueId
    ? await repo.findIssueForCheck(organization.id, query.issueId, viewerOf(ctx))
    : null;
  if (query.issueId && !issue) throw new AppError(404, 'ISSUE_NOT_FOUND', 'Issue not found');
  const estimateHours =
    query.estimateHours ?? (issue?.estimateHours ? issue.estimateHours.toNumber() : null);
  const dueDate = query.dueDate ?? (issue?.dueDate ? isoOf(issue.dueDate) : null);

  const period = periodFor('week', dueDate ?? currentAnchor(organization.timezone));
  // The issue itself is left out of "current", so assigning it to someone who already holds it
  // does not count it twice.
  const { results } = await load(
    ctx,
    [member.id],
    period,
    issue ? { issueId: issue.id } : undefined,
  );
  const current = results.get(member.id)!;
  const hasOpenChildren = issue
    ? (await repo.parentsWithOpenChildren(organization.id, [issue.id])).has(issue.id)
    : false;
  const projected = projectAssignment(current, { estimateHours, dueDate, hasOpenChildren });

  const detailed = await seesDetail(ctx, member.id);
  return {
    member: { id: member.id, name: member.user.name },
    from: period.from,
    to: period.to,
    detailed,
    counts: projected.counts,
    reason: projected.reason,
    currentLabel: current.label,
    currentUtilization: detailed ? current.utilization : null,
    projectedLabel: projected.label,
    projectedUtilization: detailed ? projected.utilization : null,
    availableHours: detailed ? current.availableHours : null,
    projectedRemainingHours: detailed ? projected.projectedRemainingHours : null,
    warn: projected.label === 'near' || projected.label === 'over',
  };
}

/**
 * The capacity check for a bulk assign, shown before saving. One person takes up to 200 issues, so
 * the hours of every chosen issue are added week by week (the week of each due date), not checked
 * one at a time: three 20 hour issues in the same week are 60 hours, not three separate 20s. It
 * builds on the same pieces as `checkAssignCapacity` (`load` and `projectAssignment`), so the two
 * agree on what counts. It reads and warns; it never refuses, and the bulk change runs as before.
 */
export async function checkBulkAssign(
  ctx: OrgContext,
  input: BulkAssignCheckInput,
): Promise<BulkAssignCheckDto> {
  const { organization, membership } = ctx;
  if (!scopeFor(membership.role, 'issues.assign')) {
    throw new AppError(403, 'FORBIDDEN', 'You do not have permission to do this');
  }
  const member = await repo.findWorker(organization.id, input.assigneeId);
  if (!member) {
    throw fieldError(422, 'VALIDATION_FAILED', 'assigneeId', 'Choose someone from this workspace');
  }

  // Issues the caller cannot see are left out, the same as the bulk change would refuse them.
  const rows = await repo.findIssuesForBulkCheck(
    organization.id,
    [...new Set(input.issueIds)],
    viewerOf(ctx),
  );
  const alreadyTheirs = rows.filter((r) => r.assigneeId === member.id).length;
  const incoming = rows.filter((r) => r.assigneeId !== member.id);
  const parents = await repo.parentsWithOpenChildren(
    organization.id,
    incoming.map((r) => r.id),
  );

  // Only an open, estimated issue with a due date and no open subtasks adds hours, the same rule
  // as `projectAssignment`. Everything else is counted apart.
  type Add = { estimateHours: number; dueDate: string };
  const byWeek = new Map<string, { period: { from: string; to: string }; adds: Add[] }>();
  let notCounted = 0;
  for (const r of incoming) {
    const estimateHours = r.estimateHours ? r.estimateHours.toNumber() : 0;
    const dueDate = r.dueDate ? isoOf(r.dueDate) : null;
    if (r.status.category === 'done' || dueDate === null || estimateHours <= 0 || parents.has(r.id)) {
      notCounted += 1;
      continue;
    }
    const period = periodFor('week', dueDate);
    const group = byWeek.get(period.from) ?? { period, adds: [] };
    group.adds.push({ estimateHours, dueDate });
    byWeek.set(period.from, group);
  }

  const detailed = await seesDetail(ctx, member.id);
  const weeks: BulkAssignWeekDto[] = [];
  for (const { period, adds } of [...byWeek.values()].sort((a, b) =>
    a.period.from.localeCompare(b.period.from),
  )) {
    const { results } = await load(ctx, [member.id], period);
    const current = results.get(member.id)!;
    // Add the issues one after another, so each sees the hours the earlier ones brought.
    let running: Parameters<typeof projectAssignment>[0] = current;
    let last: ReturnType<typeof projectAssignment> | null = null;
    for (const add of adds) {
      last = projectAssignment(running, { ...add, hasOpenChildren: false });
      running = { ...running, remainingHours: last.projectedRemainingHours, label: last.label };
    }
    if (!last) continue;
    weeks.push({
      from: period.from,
      to: period.to,
      issues: adds.length,
      addedHours: adds.reduce((sum, a) => sum + a.estimateHours, 0),
      currentLabel: current.label,
      projectedLabel: last.label,
      currentUtilization: detailed ? current.utilization : null,
      projectedUtilization: detailed ? last.utilization : null,
      availableHours: detailed ? current.availableHours : null,
      projectedRemainingHours: detailed ? last.projectedRemainingHours : null,
      warn: last.label === 'near' || last.label === 'over',
    });
  }

  const overWeeks = weeks.filter((w) => w.projectedLabel === 'over').length;
  const nearWeeks = weeks.filter((w) => w.projectedLabel === 'near').length;
  return {
    member: { id: member.id, name: member.user.name },
    detailed,
    alreadyTheirs,
    notCounted,
    weeks,
    overWeeks,
    nearWeeks,
    warn: overWeeks + nearWeeks > 0,
  };
}

/**
 * What the existing assign flow records beside the change: the assignee's projected band. It is
 * best effort and never stops an assignment, so any failure here is swallowed.
 */
export async function capacityNote(
  ctx: OrgContext,
  issueId: string,
  assigneeId: string,
): Promise<{ label: string; utilization: number | null; warn: boolean } | null> {
  try {
    const check = await checkAssignCapacity(ctx, { assigneeId, issueId });
    return {
      label: check.projectedLabel,
      utilization: check.projectedUtilization,
      warn: check.warn,
    };
  } catch {
    return null;
  }
}
