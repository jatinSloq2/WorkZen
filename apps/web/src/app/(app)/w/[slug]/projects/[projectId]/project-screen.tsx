'use client';

import { useQuery } from '@tanstack/react-query';
import { todayIn } from '@work/shared';
import { ArrowLeft, CalendarClock, Crown, UserRound, Users } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { BentoCard, BentoGrid } from '@/components/layout/bento';
import { PageContainer, PageHeader } from '@/components/layout/page';
import { EmptyState, LoadingState } from '@/components/layout/states';
import { Alert } from '@/components/ui/alert';
import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { workspacePath } from '@/features/navigation/nav';
import { useOrg } from '@/features/organizations/org-context';
import { Board } from '@/features/board/board';
import { ProjectChatButton } from '@/features/chat/team-chat-button';
import { ProjectSlackCard } from '@/features/slack/project-slack';
import { ProjectRepositoriesCard } from '@/features/github/project-repositories';
import { ExportCsvButton } from '@/features/issues/export-csv-button';
import { IssueList } from '@/features/issues/issue-list';
import { projectsApi } from '@/features/projects/api';
import { PriorityBadge, StatusBadge, VisibilityBadge } from '@/features/projects/badges';
import { projectKey } from '@/features/projects/hooks';
import { MembersPanel } from '@/features/projects/members-panel';
import { MilestonesCard } from '@/features/projects/milestones-card';
import { SettingsPanel } from '@/features/projects/settings-panel';
import { ApiError } from '@/lib/api-client';
import { formatDate, formatDateOnly } from '@/lib/format';

export function ProjectScreen() {
  const { projectId } = useParams<{ projectId: string }>();
  const { organization, can } = useOrg();
  const back = workspacePath(organization.slug, '/projects');

  const project = useQuery({
    queryKey: projectKey(organization.id, projectId),
    queryFn: () => projectsApi.get(organization.id, projectId),
    retry: (count, err) => !(err instanceof ApiError && err.status === 404) && count < 2,
  });

  if (project.isPending) return <LoadingState label="Loading project" />;
  if (project.isError) {
    const missing = project.error instanceof ApiError && project.error.status === 404;
    return (
      <PageContainer>
        <EmptyState
          title={missing ? 'This project does not exist' : 'We couldn’t load this project'}
          description={
            missing ? 'It may have been deleted, or you may not have access to it.' : undefined
          }
          action={
            missing ? (
              <Button asChild>
                <Link href={back}>Back to projects</Link>
              </Button>
            ) : (
              <Button onClick={() => project.refetch()}>Try again</Button>
            )
          }
        />
      </PageContainer>
    );
  }

  const p = project.data;
  const archived = p.archivedAt !== null;
  const today = todayIn(organization.timezone);
  const pastTarget =
    !archived && p.status !== 'completed' && p.targetDate !== null && p.targetDate < today;
  const nextMilestone = p.milestones.find((m) => !m.completedAt);
  const showSettings = p.access.canManage || p.access.canArchive;

  return (
    <PageContainer>
      <Link
        href={back}
        className="inline-flex items-center gap-1.5 text-[13px] text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" aria-hidden /> All projects
      </Link>
      <PageHeader
        actions={<ProjectChatButton projectId={projectId} />}
        title={
          <span className="flex min-w-0 items-center gap-3">
            <span className="min-w-0 truncate">{p.name}</span>
            <Badge className="shrink-0 font-mono">{p.key}</Badge>
          </span>
        }
        description={
          <span className="flex flex-wrap items-center gap-2">
            {archived ? <Badge>Archived</Badge> : <StatusBadge status={p.status} />}
            <PriorityBadge priority={p.priority} />
            <VisibilityBadge visibility={p.visibility} />
          </span>
        }
      />

      {archived && (
        <Alert variant="warning">
          This project was archived on {formatDate(p.archivedAt!, organization.timezone)} and is
          read-only.
          {p.access.canArchive && ' Restore it from the Settings tab.'}
        </Alert>
      )}

      <Tabs defaultValue="overview">
        <TabsList>
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="board">Board</TabsTrigger>
          <TabsTrigger value="issues">Issues</TabsTrigger>
          <TabsTrigger value="members">Members</TabsTrigger>
          {showSettings && <TabsTrigger value="settings">Settings</TabsTrigger>}
        </TabsList>

        <TabsContent value="overview" className="pt-5">
          <BentoGrid>
            <BentoCard span={8} variant="neo" title="Progress">
              <div className="space-y-5">
                <div className="space-y-5">
                  <div>
                    <div className="mb-2 flex items-end justify-between gap-3">
                      <p className="text-[2.25rem] font-bold leading-none tabular-nums">
                        {p.issuesDone}
                        <span className="text-lg font-semibold text-muted-foreground">
                          {' '}
                          / {p.issueCount}
                        </span>
                      </p>
                      <p className="text-[13px] text-muted-foreground">issues done</p>
                    </div>
                    <Progress
                      value={p.issuesDone}
                      max={Math.max(p.issueCount, 1)}
                      label="Issues done"
                    />
                  </div>
                  <div>
                    <div className="mb-2 flex items-end justify-between gap-3 text-[13px] text-muted-foreground">
                      <span className="tabular-nums">
                        {p.milestonesDone} / {p.milestoneCount} milestones done
                      </span>
                    </div>
                    <Progress
                      value={p.milestonesDone}
                      max={Math.max(p.milestoneCount, 1)}
                      label="Milestones done"
                    />
                  </div>
                </div>
                <dl className="grid gap-4 border-t border-divider pt-4 text-[13px] sm:grid-cols-3">
                  <div>
                    <dt className="text-xs text-subtle">Start</dt>
                    <dd className="font-semibold tabular-nums">
                      {p.startDate ? formatDateOnly(p.startDate) : 'Not set'}
                    </dd>
                  </div>
                  <div>
                    <dt className="flex items-center gap-1.5 text-xs text-subtle">
                      <CalendarClock className="size-3.5" aria-hidden /> Target
                    </dt>
                    <dd className="flex flex-wrap items-center gap-2 font-semibold tabular-nums">
                      {p.targetDate ? formatDateOnly(p.targetDate) : 'Not set'}
                      {pastTarget && <Badge tone="danger">Past target</Badge>}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-subtle">Next milestone</dt>
                    <dd className="font-semibold">
                      {nextMilestone
                        ? `${nextMilestone.name}${nextMilestone.dueDate ? `, ${formatDateOnly(nextMilestone.dueDate)}` : ''}`
                        : p.milestoneCount > 0
                          ? 'All done'
                          : 'None yet'}
                    </dd>
                  </div>
                </dl>
              </div>
            </BentoCard>

            <BentoCard span={4} title="People">
              <ul className="space-y-3 text-[13px]">
                <li className="flex items-center gap-3">
                  <Crown className="size-4 shrink-0 text-subtle" aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block text-xs text-subtle">Owner</span>
                    {p.owner ? (
                      <Link
                        href={workspacePath(organization.slug, `/people/${p.owner.id}`)}
                        className="font-semibold hover:underline"
                      >
                        {p.owner.name}
                      </Link>
                    ) : (
                      <span className="text-muted-foreground">No owner</span>
                    )}
                  </span>
                </li>
                <li className="flex items-center gap-3">
                  <UserRound className="size-4 shrink-0 text-subtle" aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block text-xs text-subtle">Manager</span>
                    {p.manager ? (
                      <Link
                        href={workspacePath(organization.slug, `/people/${p.manager.id}`)}
                        className="font-semibold hover:underline"
                      >
                        {p.manager.name}
                      </Link>
                    ) : (
                      <span className="text-muted-foreground">No manager</span>
                    )}
                  </span>
                </li>
                <li className="flex items-center gap-3">
                  <Users className="size-4 shrink-0 text-subtle" aria-hidden />
                  <span className="tabular-nums">
                    {p.memberCount} {p.memberCount === 1 ? 'person' : 'people'}, {p.teamCount}{' '}
                    {p.teamCount === 1 ? 'team' : 'teams'}
                  </span>
                </li>
              </ul>
              {p.members.length > 0 && (
                <div className="mt-4 flex -space-x-1.5" aria-hidden>
                  {p.members.slice(0, 6).map((m) => (
                    <Avatar
                      key={m.memberId}
                      name={m.name}
                      size="sm"
                      className="ring-2 ring-surface"
                    />
                  ))}
                </div>
              )}
            </BentoCard>

            <MilestonesCard project={p} />

            <BentoCard span={4} title="About">
              <p className="whitespace-pre-line text-[13px] text-muted-foreground">
                {p.description ?? 'No description yet.'}
              </p>
              <p className="mt-4 text-xs text-subtle">
                Created {formatDate(p.createdAt, organization.timezone)}
              </p>
            </BentoCard>
          </BentoGrid>
        </TabsContent>

        <TabsContent value="board" className="pt-5">
          <Board projectId={p.id} canCreate={!archived && can('issues.create')} />
        </TabsContent>

        <TabsContent value="issues" className="pt-5">
          <ExportCsvButton projectId={p.id} />
          {!archived && can('import.manage') && p.access.canManage && (
            <Button asChild variant="secondary" className="mb-3 ml-3">
              <Link href={workspacePath(organization.slug, `/projects/${p.id}/import`)}>Import CSV</Link>
            </Button>
          )}
          <IssueList
            fixed={{ projectId: p.id }}
            showProject={false}
            canCreateIn={archived ? undefined : p.id}
            emptyHint="Create the first issue to start planning the work."
          />
        </TabsContent>

        <TabsContent value="members" className="pt-5">
          <MembersPanel project={p} />
          <ProjectRepositoriesCard projectId={p.id} />
          <ProjectSlackCard projectId={p.id} />
        </TabsContent>

        {showSettings && (
          <TabsContent value="settings" className="pt-5">
            <SettingsPanel key={`${p.updatedAt}-${p.archivedAt}`} project={p} />
          </TabsContent>
        )}
      </Tabs>
    </PageContainer>
  );
}
