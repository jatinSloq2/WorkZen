import type { TimesheetDto, TimesheetQuery, TimesheetRowDto } from '@work/shared';
import { buildGrid, issueKey, todayIn, weekOf } from '@work/shared';
import { AppError } from '../../lib/errors';
import type { OrgContext } from '../../middleware/organization';
import { timeReach, visibleIssueIds } from '../accountability/accountability.access';
import * as workLogsRepo from '../work-logs/work-logs.repository';
import * as workloadRepo from '../workload/workload.repository';

const toDate = (v: string) => new Date(`${v}T00:00:00.000Z`);
const dateOnly = (d: Date) => d.toISOString().slice(0, 10);
const HIDDEN = '__hidden__';

/**
 * One person's week (Monday to Sunday in the organization's time zone): hours per day and per
 * issue, with totals. Owners and admins open anybody's; a manager the people in their projects; a
 * team lead the people in their teams; an employee only their own. The page only shows hours and
 * issues: no ranking, no average across people, no comparison, no total across people.
 *
 * Time on issues the viewer cannot open: in their OWN timesheet it is one row of hours without
 * the issue; in somebody else's it is left out (and `partialView` says the view may be partial).
 */
export async function get(ctx: OrgContext, query: TimesheetQuery): Promise<TimesheetDto> {
  const { organization, membership } = ctx;
  const reach = await timeReach(ctx);
  const today = todayIn(organization.timezone);
  const week = weekOf(query.week ?? today);

  const workers = await workloadRepo.listWorkers(
    organization.id,
    reach.all ? undefined : [...reach.ids],
  );
  const people = workers
    .map((p) => ({ id: p.id, name: p.user.name }))
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));

  const targetId = query.memberId ?? membership.id;
  let target = people.find((p) => p.id === targetId) ?? null;
  // A viewer holds no work, so they are not in the list of workers: their own page is empty.
  if (!target && targetId === membership.id) {
    target = { id: membership.id, name: ctx.user.name };
    if (!people.some((p) => p.id === target!.id)) people.push(target);
  }
  // Somebody outside the caller's reach (or another workspace) answers like a person who is not there.
  if (!target || (!reach.all && !reach.ids.has(target.id))) {
    throw new AppError(404, 'PERSON_NOT_FOUND', 'Person not found');
  }
  const isSelf = target.id === membership.id;

  const logs = await workLogsRepo.listForTimesheet(
    organization.id,
    target.id,
    toDate(week.from),
    toDate(week.to),
  );
  const visible = await visibleIssueIds(
    organization.id,
    [...new Set(logs.map((l) => l.issueId))],
    membership.role,
    membership.id,
  );

  const cells = logs.flatMap((l) => {
    if (visible.has(l.issueId)) return [{ issueId: l.issueId, workDate: dateOnly(l.workDate), minutes: l.minutes }];
    return isSelf ? [{ issueId: HIDDEN, workDate: dateOnly(l.workDate), minutes: l.minutes }] : [];
  });
  const grid = buildGrid(cells, week.days);

  const info = new Map(logs.map((l) => [l.issueId, l.issue] as const));
  const rows: TimesheetRowDto[] = grid.rows.map((r) => {
    const issue = info.get(r.issueId);
    return {
      issue:
        r.issueId !== HIDDEN && issue
          ? {
              id: issue.id,
              key: issueKey(issue.project.key, issue.number),
              title: issue.title,
              project: issue.project,
            }
          : null,
      minutesByDay: r.minutesByDay,
      totalMinutes: r.totalMinutes,
    };
  });
  // By issue key, never by hours. Time on issues the viewer cannot open goes last.
  rows.sort((a, b) =>
    a.issue && b.issue
      ? a.issue.key.localeCompare(b.issue.key, undefined, { numeric: true })
      : a.issue
        ? -1
        : b.issue
          ? 1
          : 0,
  );

  const needsReview = logs
    .filter((l) => l.needsReview && (visible.has(l.issueId) || isSelf))
    .map((l) => ({
      id: l.id,
      issueKey: visible.has(l.issueId) ? issueKey(l.issue.project.key, l.issue.number) : null,
      workDate: dateOnly(l.workDate),
      minutes: l.minutes,
    }));

  return {
    from: week.from,
    to: week.to,
    days: week.days,
    today,
    timezone: organization.timezone,
    member: target,
    isSelf,
    rows,
    dayTotals: grid.dayTotals,
    totalMinutes: grid.totalMinutes,
    needsReview,
    // Fixed by role, not by data, so it never reveals whether anything was left out.
    partialView: !isSelf && !reach.all,
    people,
  };
}
