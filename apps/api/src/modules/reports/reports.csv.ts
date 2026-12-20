import { REPORT_MIN_GROUP, type FlowDto, type MyReportDto, type OrganizationReportDto, type ProjectReportDto, type Rate, type Stat, type TeamReportDto } from '@work/shared';
import { csvRow } from '../../lib/csv';

/*
 * Phase 11B: a report as CSV. One tidy table, the same for every report:
 *   Section, Period, Measure, Value, Count, Note
 * "Count" is the number of issues (or days, or requests) behind the value. A figure hidden by the
 * small-group rule has an empty Value and says so in Note. Every cell goes through csvCell, so a
 * title that starts with = + - or @ cannot run as a formula in a spreadsheet. No row names a person.
 */

export const BOM = '\uFEFF';
export const CSV_HEADER = ['Section', 'Period', 'Measure', 'Value', 'Count', 'Note'];

type Row = [string, string, string, unknown, unknown, string];
const SMALL = `Fewer than ${REPORT_MIN_GROUP} in the group: figure not shown`;

const stat = (section: string, period: string, measure: string, s: Stat, unit: string): Row[] => {
  const note = s.suppressed ? SMALL : '';
  return (['mean', 'median', 'p85'] as const).map((k): Row => [
    section,
    period,
    `${measure}, ${k === 'p85' ? '85th percentile' : k} (${unit})`,
    s[k],
    s.count,
    note,
  ]);
};
const rate = (section: string, measure: string, r: Rate): Row => [section, '', `${measure} (%)`, r.percent, r.whole, r.suppressed ? SMALL : ''];

function flowRows(f: FlowDto): Row[] {
  const rows: Row[] = [];
  for (const p of f.series) {
    rows.push(['Throughput', p.key, 'Issues created', p.created, p.created, '']);
    rows.push(['Throughput', p.key, 'Issues completed', p.completed, p.completed, '']);
    rows.push(['Scope change', p.key, 'Created minus completed', p.scopeChange, '', '']);
    rows.push(['Burn-up', p.key, 'Created so far', p.cumulativeCreated, '', '']);
    rows.push(['Burn-up', p.key, 'Completed so far', p.cumulativeCompleted, '', '']);
    rows.push(...stat('Cycle time', p.key, 'Cycle time', p.cycleTimeDays, 'days'));
  }
  rows.push(...stat('Cycle time', 'Whole range', 'Cycle time', f.cycleTime, 'days'));
  rows.push(['Cycle time', 'Whole range', 'Completed without a recorded start', f.cycleTimeMissing, f.cycleTimeMissing, '']);
  rows.push(['Review', 'Whole range', 'Review decisions', f.review.decisions, f.review.decisions, '']);
  rows.push(['Review', 'Whole range', 'Decisions asking for changes', f.review.changesRequested, f.review.decisions, '']);
  rows.push(rate('Review', 'Share of decisions asking for changes', f.review.changesRequestedRate));
  rows.push(...stat('Review', 'Whole range', 'Review turnaround', f.review.turnaroundHours, 'hours'));
  rows.push(['Review', 'Now', 'Review requests waiting for an answer', f.review.pendingRequests, f.review.pendingRequests, '']);
  rows.push(['Blockers', 'Whole range', 'Blockers raised', f.blockers.raised, f.blockers.raised, '']);
  rows.push(['Blockers', 'Whole range', 'Blockers resolved', f.blockers.resolved, f.blockers.resolved, '']);
  rows.push(...stat('Blockers', 'Whole range', 'Blocker resolution time', f.blockers.resolutionDays, 'days'));
  rows.push(['Blockers', 'Now', 'Open blockers', f.blockers.open, f.blockers.open, '']);
  for (const b of f.blockers.openByAge) rows.push(['Open blockers by age', b.label, 'Open blockers', b.count, b.count, '']);
  rows.push(['Overdue', 'Now', 'Overdue open issues', f.overdue.count, f.overdue.openWithDueDate, '']);
  rows.push(rate('Overdue', 'Overdue share of open issues with a due date', f.overdue.rate));
  for (const o of f.overdue.issues) rows.push(['Overdue issues', o.dueDate, o.title, o.daysOverdue, '', `${o.key}, days overdue`]);
  for (const e of f.estimate.series) {
    rows.push(['Estimate against logged time', e.key, 'Estimated hours', e.estimatedHours, e.issues, '']);
    rows.push(['Estimate against logged time', e.key, 'Logged hours', e.loggedHours, e.issues, '']);
    rows.push(['Estimate against logged time', e.key, 'Logged as % of estimate', e.ratioPercent, e.issues, e.ratioPercent === null && e.issues > 0 ? SMALL : '']);
  }
  rows.push(['Estimate against logged time', 'Whole range', 'Completed without an estimate', f.estimate.withoutEstimate.issues, f.estimate.withoutEstimate.issues, '']);
  return rows;
}

export function organizationRows(r: OrganizationReportDto): Row[] {
  const rows: Row[] = [];
  for (const p of r.series) {
    rows.push(['Created and completed', p.key, 'Issues created', p.created, p.created, '']);
    rows.push(['Created and completed', p.key, 'Issues completed', p.completed, p.completed, '']);
  }
  rows.push(['Open work', 'Now', 'Open issues', r.open.count, r.open.count, '']);
  rows.push(rate('Open work', 'Open issues with an assignee', r.open.withOwner));
  rows.push(rate('Open work', 'Overdue share of open issues with a due date', r.open.overdue));
  rows.push(...stat('Open work', 'Now', 'Age of open issues', r.open.averageAgeDays, 'days'));
  rows.push(['Open work', 'Now', 'In review', r.open.inReview, r.open.inReview, '']);
  rows.push(['Open work', 'Now', 'Blocked', r.open.blocked, r.open.blocked, '']);
  for (const s of r.statuses) rows.push(['Status', s.category, 'Issues', s.count, s.count, '']);
  for (const p of r.projects) {
    const sec = `Project ${p.key}`;
    rows.push([sec, 'Whole range', 'Created', p.created, p.created, ''], [sec, 'Whole range', 'Completed', p.completed, p.completed, '']);
    rows.push([sec, 'Now', 'Open', p.open, p.open, ''], [sec, 'Now', 'In review', p.inReview, p.inReview, ''], [sec, 'Now', 'Blocked', p.blocked, p.blocked, '']);
    rows.push(rate(sec, 'Open issues with an assignee', p.withOwner), rate(sec, 'Overdue share', p.overdue));
    rows.push(...stat(sec, 'Now', 'Age of open issues', p.averageAgeDays, 'days'));
  }
  return rows;
}

export const projectRows = (r: ProjectReportDto): Row[] => flowRows(r.flow);

export function teamRows(r: TeamReportDto): Row[] {
  const rows = flowRows(r.flow);
  for (const d of r.capacity.days) {
    rows.push(['Capacity against planned work', d.date, 'Available hours', d.availableHours, r.capacity.people, '']);
    rows.push(['Capacity against planned work', d.date, 'Planned hours', d.plannedHours, d.plannedIssues, '']);
    rows.push(['Capacity against planned work', d.date, 'Planned as % of available', d.utilization, '', r.capacity.suppressed ? SMALL : '']);
  }
  rows.push(['Capacity against planned work', 'Whole range', 'Open issues due without an estimate', r.capacity.unestimatedDue, r.capacity.unestimatedDue, '']);
  return rows;
}

export function myRows(r: MyReportDto): Row[] {
  const rows: Row[] = [];
  for (const p of r.completed.series) rows.push(['Issues completed', p.key, 'Issues completed', p.count, p.count, '']);
  for (const p of r.timeLogged.series) rows.push(['Time logged', p.key, 'Hours logged', p.hours, '', '']);
  const q = r.reviewRequests;
  rows.push(['Review requests', 'Whole range', 'Requests made', q.requested, q.requested, '']);
  rows.push(['Review requests', 'Whole range', 'Answered', q.answered, q.answered, ''], ['Review requests', 'Whole range', 'Asked for changes', q.changesRequested, q.answered, '']);
  rows.push(...stat('Review requests', 'Whole range', 'Turnaround', q.turnaroundHours, 'hours'));
  const b = r.blockersRaised;
  rows.push(['Blockers I raised', 'Whole range', 'Raised', b.raised, b.raised, ''], ['Blockers I raised', 'Whole range', 'Resolved', b.resolved, b.resolved, ''], ['Blockers I raised', 'Now', 'Open', b.open, b.open, '']);
  rows.push(...stat('Blockers I raised', 'Whole range', 'Resolution time', b.resolutionDays, 'days'));
  return rows;
}

export function toCsv(rows: Row[]): string {
  return BOM + csvRow(CSV_HEADER) + rows.map((r) => csvRow(r.map((c) => (c === null ? '' : c)))).join('');
}
