'use client';

import { useQuery } from '@tanstack/react-query';
import { UTILIZATION_TEXT, type FlowDto, type ReportMetaDto } from '@work/shared';
import { BarChart3 } from 'lucide-react';
import { ChevronRight } from 'lucide-react';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { EmptyState } from '@/components/layout/states';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useOrg } from '@/features/organizations/org-context';
import { formatDateOnly } from '@/lib/format';
import { exportPath, reportsApi, reportsKey, type ReportParams } from './api';
import { BarChart, LineChart } from './charts';
import { CsvButton, Measure, ReportError, Section, SmallGroupNote, rateText, statText } from './parts';

type PanelProps = { params: ReportParams; subjectId?: string };

function Header({ meta, csv }: { meta: ReportMetaDto; csv: string }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-[13px] text-muted-foreground">
        {formatDateOnly(meta.range.from)} to {formatDateOnly(meta.range.to)}, by {meta.range.groupBy}, in
        the {meta.range.timezone} time zone{meta.filtered ? ', narrowed by your filter' : ''}.
        {meta.partialView && ' Counts only the work you can open.'}
      </p>
      <CsvButton href={csv} />
    </div>
  );
}

function Loading() {
  return (
    <div className="space-y-3" aria-busy="true" aria-live="polite">
      <span className="sr-only">Loading the report</span>
      <Skeleton className="h-24 w-full" />
      <Skeleton className="h-56 w-full" />
    </div>
  );
}

function Nothing() {
  return (
    <EmptyState
      icon={BarChart3}
      title="Nothing to report for these dates"
      description="No issues you can see were created or completed in this range. Try a longer range or remove the filter."
    />
  );
}

function FlowSections({ f }: { f: FlowDto }) {
  const labels = f.series.map((p) => p.label);
  const empty = f.totals.created === 0 && f.totals.completed === 0 && f.overdue.openWithDueDate === 0 && f.blockers.open === 0;
  if (empty && f.cycleTime.count === 0) return <Nothing />;
  return (
    <>
      <Section title="Flow" note="How much work arrived and how much was finished, week by week.">
        <BarChart
          title="Created and completed"
          summary={`${f.totals.created} created and ${f.totals.completed} completed in the range.`}
          labels={labels}
          series={[
            { name: 'Created', values: f.series.map((p) => p.created), tone: 'info' },
            { name: 'Completed', values: f.series.map((p) => p.completed), tone: 'success' },
          ]}
        />
        <LineChart
          title="Burn-up: all work created and all work completed so far"
          summary="The gap between the lines is the work still open."
          labels={labels}
          series={[
            { name: 'Created so far', values: f.series.map((p) => p.cumulativeCreated), tone: 'info' },
            { name: 'Completed so far', values: f.series.map((p) => p.cumulativeCompleted), tone: 'success' },
          ]}
        />
        <div className="grid gap-3 md:grid-cols-2">
          <Measure
            title="Throughput"
            value={`${f.totals.completed} completed`}
            detail={`${f.totals.created} created in the same range`}
            means="Issues that are done now and were moved to done in this range."
            doesNot="how hard anyone worked. An issue that was reopened is not counted until it is done again."
          />
          <Measure
            title="Scope change"
            value={`${f.totals.created - f.totals.completed >= 0 ? '+' : ''}${f.totals.created - f.totals.completed}`}
            detail="created minus completed"
            means="Whether open work grew (above zero) or shrank (below zero) over the range."
            doesNot="that growth is bad. New work arriving is normal."
          />
        </div>
      </Section>

      <Section title="Cycle time" note="From the first time work started to done.">
        <div className="grid gap-3 md:grid-cols-3">
          <Measure title="Median" value={statText(f.cycleTime, 'days', 'median')} detail={`${f.cycleTime.count} issues`} means="Half of the finished issues took less than this." doesNot="how long the next one will take." />
          <Measure title="85th percentile" value={statText(f.cycleTime, 'days', 'p85')} means="Nearly all (85 in 100) finished issues took this long or less." doesNot="a promise or a deadline." />
          <Measure title="Average" value={statText(f.cycleTime, 'days', 'mean')} means="The mean of the cycle times." doesNot="what is typical: a few slow issues pull it up, so read the median first." />
        </div>
        <LineChart
          title="Median cycle time per period"
          summary="Periods with fewer than five finished issues are left out of the line."
          labels={labels}
          unit=" d"
          series={[{ name: 'Median days', values: f.series.map((p) => p.cycleTimeDays.median), tone: 'primary' }]}
        />
        {f.cycleTimeMissing > 0 && (
          <p className="text-xs text-subtle">{f.cycleTimeMissing} finished issues were never recorded as started, so they are not in the cycle time.</p>
        )}
        {f.completionUnknown > 0 && (
          <p className="text-xs text-subtle">{f.completionUnknown} done issues have no recorded completion date and are not in the series.</p>
        )}
      </Section>

      <Section title="Review" note="How long finished work waits for a decision, and how often it comes back.">
        <div className="grid gap-3 md:grid-cols-3">
          <Measure title="Review turnaround (median)" value={statText(f.review.turnaroundHours, 'hours', 'median')} detail={`${f.review.turnaroundHours.count} answered requests; 85th percentile ${statText(f.review.turnaroundHours, 'hours', 'p85')}`} means="Time from asking for a review to the decision." doesNot="how long the review itself took. Waiting is counted too." />
          <Measure title="Changes asked for" value={rateText(f.review.changesRequestedRate)} detail={`${f.review.changesRequested} of ${f.review.decisions} decisions`} means="The share of decisions that sent work back." doesNot="the quality of anyone’s work. Some work is meant to be iterated." />
          <Measure title="Waiting now" value={`${f.review.pendingRequests}`} detail="review requests with no answer yet" means="Issues in review or testing with a request nobody has answered." doesNot="that the reviewer is late. They may not have seen it." />
        </div>
      </Section>

      <Section title="Blockers" note="Where work got stuck.">
        <div className="grid gap-3 md:grid-cols-3">
          <Measure title="Resolution time (median)" value={statText(f.blockers.resolutionDays, 'days', 'median')} detail={`${f.blockers.resolved} resolved, ${f.blockers.raised} raised in the range`} means="Time from raising a blocker to resolving it." doesNot="how hard it was to fix." />
          <Measure title="Open now" value={`${f.blockers.open}`} means="Blockers nobody has resolved yet." doesNot="that the work is stopped. Some blockers are only warnings." />
        </div>
        <BarChart
          title="Open blockers by age"
          summary={`${f.blockers.open} open blockers, grouped by how long they have been open.`}
          labels={f.blockers.openByAge.map((b) => b.label)}
          series={[{ name: 'Open blockers', values: f.blockers.openByAge.map((b) => b.count), tone: 'warning' }]}
        />
      </Section>

      <Section title="Overdue" note="Open issues past their due date, by the organization’s calendar.">
        <Measure title="Overdue share" value={rateText(f.overdue.rate)} detail={`${f.overdue.count} overdue of ${f.overdue.openWithDueDate} open issues with a due date`} means="Open issues whose due date has passed." doesNot="issues without a due date, which are not counted either way." />
        {f.overdue.issues.length > 0 && (
          <Table>
            <caption className="sr-only">The oldest overdue issues</caption>
            <TableHeader><TableRow><TableHead>Issue</TableHead><TableHead>Title</TableHead><TableHead>Due</TableHead><TableHead className="text-right">Days overdue</TableHead></TableRow></TableHeader>
            <TableBody>
              {f.overdue.issues.map((i) => (
                <TableRow key={i.key}>
                  <TableCell>{i.key}</TableCell><TableCell>{i.title}</TableCell>
                  <TableCell>{formatDateOnly(i.dueDate)}</TableCell><TableCell className="text-right tabular-nums">{i.daysOverdue}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        {f.overdue.truncated && <p className="text-xs text-subtle">Showing the 50 oldest. The count above is exact.</p>}
      </Section>

      <Section title="Estimate against logged time" note="For issues completed in the range that had an estimate.">
        <Measure
          title="Logged as a share of estimate"
          value={f.estimate.ratioPercent === null ? `Not shown (${f.estimate.issues} issues)` : `${f.estimate.ratioPercent}%`}
          detail={`${f.estimate.loggedHours} h logged against ${f.estimate.estimatedHours} h estimated over ${f.estimate.issues} issues. ${f.estimate.withoutEstimate.issues} finished without an estimate (${f.estimate.withoutEstimate.loggedHours} h logged).`}
          means="How the time spent compares with the guess made beforehand."
          doesNot="that over 100% is a failure. Estimates are guesses, and not all work is logged."
        />
        <BarChart
          title="Estimated and logged hours per period"
          summary="Hours for issues completed in each period."
          labels={labels}
          unit=" h"
          series={[
            { name: 'Estimated', values: f.estimate.series.map((p) => p.estimatedHours), tone: 'info' },
            { name: 'Logged', values: f.estimate.series.map((p) => p.loggedHours), tone: 'primary' },
          ]}
        />
      </Section>
      <SmallGroupNote />
    </>
  );
}

function useReport<T>(kind: string, params: ReportParams, subjectId: string | undefined, load: (orgId: string) => Promise<T>, enabled = true) {
  const { organization } = useOrg();
  return useQuery({
    queryKey: reportsKey(organization.id, kind, subjectId, params),
    queryFn: () => load(organization.id),
    enabled,
    // Reports are per person and per visibility: never reuse an old answer for long.
    staleTime: 0,
  });
}

export function OrganizationPanel({ params, subjectId }: PanelProps) {
  const { organization } = useOrg();
  const q = useReport('organization', params, subjectId, (id) => reportsApi.organization(id, params));
  if (q.isPending) return <Loading />;
  if (q.isError) return <ReportError error={q.error} />;
  const r = q.data;
  const empty = r.projects.length === 0;
  return (
    <div className="space-y-8">
      <Header meta={r} csv={exportPath(organization.id, '/organization', params)} />
      {empty ? <Nothing /> : (
        <>
          <Section title="Created and completed">
            <BarChart
              title="Issues created and completed"
              summary={`${r.totals.created} created and ${r.totals.completed} completed in the range.`}
              labels={r.series.map((p) => p.label)}
              series={[
                { name: 'Created', values: r.series.map((p) => p.created), tone: 'info' },
                { name: 'Completed', values: r.series.map((p) => p.completed), tone: 'success' },
              ]}
            />
          </Section>
          <Section title="Open work right now">
            <div className="grid gap-3 md:grid-cols-3">
              <Measure title="Open issues" value={r.open.count} means="Issues that are not done." doesNot="a measure of how busy anyone is." />
              <Measure title="With an owner" value={rateText(r.open.withOwner)} detail={`${r.open.withOwner.part} of ${r.open.withOwner.whole} open issues`} means="Open issues that have an assignee." doesNot="who is working on them or how much." />
              <Measure title="Overdue" value={rateText(r.open.overdue)} detail={`${r.open.overdue.part} of ${r.open.overdue.whole} open issues with a due date`} means="Open issues past their due date." doesNot="issues with no due date." />
              <Measure title="Average age" value={statText(r.open.averageAgeDays, 'days', 'mean')} detail={`Median ${statText(r.open.averageAgeDays, 'days', 'median')}`} means="How long the open issues have existed." doesNot="how long anyone has worked on them." />
              <Measure title="In review" value={r.open.inReview} means="Issues waiting in review." doesNot="that anyone is late." />
              <Measure title="Blocked" value={r.open.blocked} means="Open issues with an unresolved blocker." doesNot="that all work on them has stopped." />
            </div>
            <BarChart
              title="Issues by status"
              summary="How many issues are in each stage."
              labels={r.statuses.map((s) => s.category.replace('_', ' '))}
              series={[{ name: 'Issues', values: r.statuses.map((s) => s.count), tone: 'primary' }]}
            />
          </Section>
          <Section title="By project" note="One row per project you can see, in alphabetical order. This table is about projects, not people.">
            <Table>
              <caption className="sr-only">Work by project</caption>
              <TableHeader>
                <TableRow>
                  <TableHead>Project</TableHead><TableHead className="text-right">Created</TableHead><TableHead className="text-right">Completed</TableHead>
                  <TableHead className="text-right">Open</TableHead><TableHead className="text-right">With owner</TableHead><TableHead className="text-right">Overdue</TableHead>
                  <TableHead className="text-right">Average age</TableHead><TableHead className="text-right">In review</TableHead><TableHead className="text-right">Blocked</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {r.projects.map((p) => (
                  <TableRow key={p.id}>
                    <TableCell><span className="font-semibold">{p.key}</span> {p.name}</TableCell>
                    <TableCell className="text-right tabular-nums">{p.created}</TableCell><TableCell className="text-right tabular-nums">{p.completed}</TableCell>
                    <TableCell className="text-right tabular-nums">{p.open}</TableCell>
                    <TableCell className="text-right tabular-nums">{rateText(p.withOwner)}</TableCell><TableCell className="text-right tabular-nums">{rateText(p.overdue)}</TableCell>
                    <TableCell className="text-right tabular-nums">{statText(p.averageAgeDays, 'd', 'mean')}</TableCell>
                    <TableCell className="text-right tabular-nums">{p.inReview}</TableCell><TableCell className="text-right tabular-nums">{p.blocked}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <SmallGroupNote />
          </Section>
        </>
      )}
    </div>
  );
}

export function ProjectPanel({ params, subjectId }: PanelProps) {
  const { organization } = useOrg();
  const q = useReport('project', params, subjectId, (id) => reportsApi.project(id, subjectId!, params), !!subjectId);
  if (!subjectId) return <EmptyState icon={BarChart3} title="Choose a project" description="Pick one of the projects you can open to see how its work flows." />;
  if (q.isPending) return <Loading />;
  if (q.isError) return <ReportError error={q.error} />;
  return (
    <div className="space-y-8">
      <Header meta={q.data} csv={exportPath(organization.id, `/projects/${subjectId}`, params)} />
      {q.data.project.archived && <Alert variant="info">This project is archived.</Alert>}
      <FlowSections f={q.data.flow} />
    </div>
  );
}

export function TeamPanel({ params, subjectId }: PanelProps) {
  const { organization } = useOrg();
  const q = useReport('team', params, subjectId, (id) => reportsApi.team(id, subjectId!, params), !!subjectId);
  if (!subjectId) return <EmptyState icon={BarChart3} title="Choose a team" description="Pick a team to see how the work of its projects flows, and its capacity against planned work." />;
  if (q.isPending) return <Loading />;
  if (q.isError) return <ReportError error={q.error} />;
  const c = q.data.capacity;
  const labels = c.days.map((d) => d.date);
  return (
    <div className="space-y-8">
      <Header meta={q.data} csv={exportPath(organization.id, `/teams/${subjectId}`, params)} />
      <Section title="Capacity against planned work" note="Per day, for the team as a whole. People are added together; nobody is listed or compared.">
        {c.suppressed && (
          <Alert variant="info">This team has fewer than five people with capacity, so the percentage is not shown. The hours are.</Alert>
        )}
        <div className="grid gap-3 md:grid-cols-3">
          <Measure title="Available" value={`${c.totals.availableHours} h`} detail={`${c.people} people${c.withoutCapacity ? `, ${c.withoutCapacity} with no capacity set` : ''}`} means="Hours the team has after weekends, holidays and approved time off." doesNot="a target to fill. People also review, help and plan." />
          <Measure title="Planned" value={`${c.totals.plannedHours} h`} detail={`${c.unestimatedDue} issues due without an estimate are not counted`} means="Estimated hours of open work due on those days." doesNot="all the work: issues with no estimate or no due date are not in it." />
          <Measure title="Planned as a share of available" value={c.totals.utilization === null ? 'Not shown' : `${c.totals.utilization}%`} detail={c.overdue.issues ? `${c.overdue.issues} issues (${c.overdue.estimatedHours} h) are due before this range and still open` : undefined} means="How full the days are with dated, estimated work." doesNot="how well anyone is doing." />
        </div>
        <BarChart
          title="Hours available and planned, per day"
          summary="Weekends and holidays have no available hours."
          labels={labels}
          unit=" h"
          series={[
            { name: 'Available', values: c.days.map((d) => d.availableHours), tone: 'info' },
            { name: 'Planned', values: c.days.map((d) => d.plannedHours), tone: 'primary' },
          ]}
        />
        <Collapsible className="text-[13px]">
      <CollapsibleTrigger className="group flex items-center gap-1 text-muted-foreground hover:text-foreground">
        <ChevronRight className="size-3.5 transition-transform group-data-[state=open]:rotate-90" aria-hidden />
        Show each day
      </CollapsibleTrigger>
      <CollapsibleContent>
          <Table>
            <caption className="sr-only">Capacity against planned work, per day</caption>
            <TableHeader><TableRow><TableHead>Day</TableHead><TableHead className="text-right">Available h</TableHead><TableHead className="text-right">Planned h</TableHead><TableHead className="text-right">Issues</TableHead><TableHead>Load</TableHead></TableRow></TableHeader>
            <TableBody>
              {c.days.map((d) => (
                <TableRow key={d.date}>
                  <TableCell>{formatDateOnly(d.date)}</TableCell>
                  <TableCell className="text-right tabular-nums">{d.availableHours}</TableCell><TableCell className="text-right tabular-nums">{d.plannedHours}</TableCell>
                  <TableCell className="text-right tabular-nums">{d.plannedIssues}</TableCell>
                  <TableCell>{d.utilization === null ? UTILIZATION_TEXT[d.label] : <><span className="tabular-nums">{d.utilization}%</span> <Badge>{UTILIZATION_TEXT[d.label]}</Badge></>}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CollapsibleContent>
      </Collapsible>
      </Section>
      <FlowSections f={q.data.flow} />
    </div>
  );
}

export function MinePanel({ params }: PanelProps) {
  const { organization } = useOrg();
  const q = useReport('mine', params, undefined, (id) => reportsApi.mine(id, params));
  if (q.isPending) return <Loading />;
  if (q.isError) return <ReportError error={q.error} />;
  const r = q.data;
  const labels = r.completed.series.map((p) => p.label);
  return (
    <div className="space-y-8">
      <Alert variant="info">Only you can see this page. It is your own numbers, for you. No one else can open it, and nothing here is used to compare people.</Alert>
      <Header meta={r} csv={exportPath(organization.id, '/mine', params)} />
      <div className="grid gap-3 md:grid-cols-2">
        <Measure title="Issues completed" value={r.completed.total} means="Issues assigned to you that are done now and were finished in this range." doesNot="your value. Some issues are small and some are large." />
        <Measure title="Time logged" value={`${r.timeLogged.totalHours} h`} means="Hours you logged on issues you can open." doesNot="all the work you did. Unlogged work is not here." />
        <Measure title="Review turnaround on your requests" value={statText(r.reviewRequests.turnaroundHours, 'hours', 'median')} detail={`${r.reviewRequests.requested} asked, ${r.reviewRequests.answered} answered, ${r.reviewRequests.changesRequested} sent back, ${r.reviewRequests.pending} waiting`} means="How long your review requests waited for an answer (median)." doesNot="how good your work was." />
        <Measure title="Blockers you raised" value={r.blockersRaised.raised} detail={`${r.blockersRaised.resolved} resolved, ${r.blockersRaised.open} open; median resolution ${statText(r.blockersRaised.resolutionDays, 'days', 'median')}`} means="Blockers you reported in this range." doesNot="that raising blockers is a problem. Raising them early is the point." />
      </div>
      <BarChart title="Issues completed per period" summary={`${r.completed.total} completed in the range.`} labels={labels} series={[{ name: 'Completed', values: r.completed.series.map((p) => p.count), tone: 'success' }]} />
      <BarChart title="Hours logged per period" summary={`${r.timeLogged.totalHours} hours in the range.`} labels={labels} unit=" h" series={[{ name: 'Logged', values: r.timeLogged.series.map((p) => p.hours), tone: 'primary' }]} />
    </div>
  );
}
