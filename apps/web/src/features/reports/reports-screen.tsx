'use client';

import { useQuery } from '@tanstack/react-query';
import { REPORT_MAX_DAYS } from '@work/shared';
import { DatePicker } from '@/components/ui/date-picker';
import { PageContainer, PageHeader } from '@/components/layout/page';
import { Skeleton } from '@/components/ui/skeleton';
import { SelectField } from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { IssueFilterControl, useIssueFilterParam } from '@/features/filters/issue-filter-control';
import { useUrlParams } from '@/features/filters/use-url-params';
import { useOrg } from '@/features/organizations/org-context';
import { reportsApi, reportsKey, type ReportParams } from './api';
import { MinePanel, OrganizationPanel, ProjectPanel, TeamPanel } from './panels';
import { ReportError } from './parts';

type Tab = 'organization' | 'project' | 'team' | 'mine';

/**
 * Phase 11B: the Reports area. Reports are about how work flows, never about people: there is no
 * person picker anywhere on this screen, and "Mine" shows only your own numbers. The date range,
 * grouping, tab and subject live in the URL, so a link shows the same report.
 */
export function ReportsScreen() {
  const { organization } = useOrg();
  const { params, update } = useUrlParams();
  const filter = useIssueFilterParam();
  const scopes = useQuery({
    queryKey: reportsKey(organization.id, 'scopes'),
    queryFn: () => reportsApi.scopes(organization.id),
  });

  if (scopes.isPending) return <PageContainer><Skeleton className="h-40 w-full" /></PageContainer>;
  if (scopes.isError) return <PageContainer><ReportError error={scopes.error} /></PageContainer>;
  const s = scopes.data;

  const tabs: { id: Tab; label: string }[] = [
    ...(s.canOrganization ? [{ id: 'organization' as const, label: 'Organization' }] : []),
    { id: 'project', label: 'Project' },
    ...(s.canTeam ? [{ id: 'team' as const, label: 'Team' }] : []),
    { id: 'mine', label: 'Mine' },
  ];
  const requested = params.get('tab') as Tab | null;
  const tab = tabs.find((t) => t.id === requested)?.id ?? tabs[0]!.id;
  const from = params.get('from') ?? undefined;
  const to = params.get('to') ?? undefined;
  const groupBy = params.get('groupBy') === 'month' ? 'month' : 'week';
  const projectId = params.get('project') ?? s.projects[0]?.id;
  const teamId = params.get('team') ?? s.teams[0]?.id;
  const report: ReportParams = { from, to, groupBy, filter: filter.json };
  const rangeError =
    from && to && (from > to
      ? 'The start date must not be after the end date.'
      : (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1 > REPORT_MAX_DAYS
        ? `A report covers at most ${REPORT_MAX_DAYS} days.`
        : null);

  return (
    <PageContainer className="space-y-6">
      <PageHeader
        title="Reports"
        description="How work flows and where it gets stuck. Reports are about work, never a scoreboard for people: nothing here ranks or compares anyone."
      />
      <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => e.preventDefault()} aria-label="Report controls">
        <div className="space-y-1 text-[13px] font-semibold">
          <label htmlFor="report-from">From</label>
          <DatePicker
            id="report-from"
            value={from ?? ''}
            onChange={(v) => update({ from: v || undefined })}
            invalid={!!rangeError}
            className="w-44"
            clearable
          />
        </div>
        <div className="space-y-1 text-[13px] font-semibold">
          <label htmlFor="report-to">To</label>
          <DatePicker
            id="report-to"
            value={to ?? ''}
            onChange={(v) => update({ to: v || undefined })}
            invalid={!!rangeError}
            className="w-44"
            clearable
          />
        </div>
        <div className="space-y-1 text-[13px] font-semibold">
          <span id="group-label">Group by</span>
          <SelectField
            value={groupBy}
            onValueChange={(v) => update({ groupBy: v === 'month' ? 'month' : undefined })}
            options={[{ value: 'week', label: 'Week' }, { value: 'month', label: 'Month' }]}
            aria-label="Group by"
          />
        </div>
        <IssueFilterControl state={filter} />
        <p className="basis-full text-xs text-subtle">
          Leave the dates empty for the last 90 days. Up to {REPORT_MAX_DAYS} days. Weeks start on Monday, in your organization’s time zone. Filters apply to issues as they are now. A filter on a person is not allowed in the organization, project and team reports.
        </p>
        {rangeError && <p role="alert" className="basis-full text-[13px] font-medium text-danger">{rangeError}</p>}
      </form>

      <Tabs value={tab} onValueChange={(v) => update({ tab: v })}>
        <TabsList aria-label="Reports">
          {tabs.map((t) => (
            <TabsTrigger key={t.id} value={t.id}>{t.label}</TabsTrigger>
          ))}
        </TabsList>
        {tab === 'project' && (
          <div className="mt-4 max-w-xs">
            <SelectField value={projectId ?? ''} onValueChange={(v) => update({ project: v })} aria-label="Project" placeholder="Choose a project" options={s.projects.map((p) => ({ value: p.id, label: `${p.key} ${p.name}` }))} />
          </div>
        )}
        {tab === 'team' && (
          <div className="mt-4 max-w-xs">
            <SelectField value={teamId ?? ''} onValueChange={(v) => update({ team: v })} aria-label="Team" placeholder="Choose a team" options={s.teams.map((t) => ({ value: t.id, label: t.name }))} />
          </div>
        )}
        <div className="mt-6">
          {rangeError ? null : (
            <>
              <TabsContent value="organization">{tab === 'organization' && <OrganizationPanel params={report} />}</TabsContent>
              <TabsContent value="project">{tab === 'project' && <ProjectPanel params={report} subjectId={projectId} />}</TabsContent>
              <TabsContent value="team">{tab === 'team' && <TeamPanel params={report} subjectId={teamId} />}</TabsContent>
              <TabsContent value="mine">{tab === 'mine' && <MinePanel params={report} />}</TabsContent>
            </>
          )}
        </div>
      </Tabs>
    </PageContainer>
  );
}
