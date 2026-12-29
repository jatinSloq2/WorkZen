'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Check,
  CalendarClock,
  FolderKanban,
  ListChecks,
  Minus,
  ScrollText,
  UserPlus,
} from 'lucide-react';
import { ROLE_LABELS, ROLE_SUMMARIES, type Permission } from '@work/shared';
import { BentoCard, BentoGrid, Stat } from '@/components/layout/bento';
import { PageContainer, PageHeader } from '@/components/layout/page';
import { EmptyState } from '@/components/layout/states';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { describeActivity } from '@/features/activity/describe';
import { useMe } from '@/features/auth/hooks';
import { issuesApi } from '@/features/issues/api';
import { IssuePriority, IssueStatusBadge } from '@/features/issues/badges';
import { issuesKey } from '@/features/issues/hooks';
import { workspacePath } from '@/features/navigation/nav';
import { useOverview } from '@/features/organizations/hooks';
import { GettingStarted } from '@/features/onboarding/getting-started';
import { useOrg } from '@/features/organizations/org-context';
import { formatDateTime } from '@/lib/format';

const abilities: { permission: Permission; label: string }[] = [
  { permission: 'members.manage', label: 'Invite and manage members' },
  { permission: 'org.settings', label: 'Change workspace settings' },
  { permission: 'audit.read', label: 'Read the activity log' },
  { permission: 'projects.create', label: 'Create projects' },
  { permission: 'issues.create', label: 'Create issues' },
  { permission: 'workflows.manage', label: 'Manage workflows' },
];

export default function OverviewPage() {
  const { organization, can } = useOrg();
  const { data: me } = useMe();
  const router = useRouter();
  const overview = useOverview(organization.id);
  const myQuery = {
    assignee: 'me' as const,
    state: 'open' as const,
    sort: 'due' as const,
    order: 'asc' as const,
    pageSize: 5,
  };
  const myIssues = useQuery({
    queryKey: [...issuesKey(organization.id), 'overview', myQuery],
    queryFn: () => issuesApi.list(organization.id, myQuery),
  });
  const data = overview.data;

  const today = new Intl.DateTimeFormat('en', {
    dateStyle: 'full',
    timeZone: organization.timezone,
  }).format(new Date());
  const first = me?.name.split(' ')[0];
  const admins = (data?.roleCounts.owner ?? 0) + (data?.roleCounts.admin ?? 0);

  return (
    <PageContainer>
      <PageHeader
        title={first ? `Hello, ${first}` : 'Hello'}
        description={`${organization.name} · ${today} · ${organization.timezone.replace(/_/g, ' ')}`}
        actions={
          can('members.manage') && (
            <Button
              onClick={() =>
                router.push(`${workspacePath(organization.slug, '/members')}?invite=1`)
              }
            >
              <UserPlus className="size-4" aria-hidden /> Invite a member
            </Button>
          )
        }
      />

      {data && (
        <GettingStarted memberCount={data.memberCount} invited={data.pendingInvitations ?? 0} />
      )}

      <BentoGrid>
        <BentoCard span={3} variant="neo">
          {data ? (
            <Stat value={data.memberCount} label="Members" hint={`${admins} owner or admin`} />
          ) : (
            <Skeleton className="h-20" />
          )}
        </BentoCard>
        <BentoCard span={3}>
          {data ? (
            data.pendingInvitations !== null ? (
              <Stat
                value={data.pendingInvitations}
                label="Open invitations"
                hint="Waiting to be accepted"
              />
            ) : (
              <Stat value={data.roleCounts.employee ?? 0} label="Employees" hint="Doing the work" />
            )
          ) : (
            <Skeleton className="h-20" />
          )}
        </BentoCard>
        <BentoCard span={3}>
          <Stat
            value={ROLE_LABELS[organization.role]}
            label="Your role"
            hint={ROLE_SUMMARIES[organization.role]}
          />
        </BentoCard>
        <BentoCard span={3}>
          {data ? (
            <Stat
              value={data.teamCount}
              label="Teams"
              hint={
                data.myTeamCount > 0
                  ? `You are in ${data.myTeamCount}`
                  : 'You are not in a team yet'
              }
            />
          ) : (
            <Skeleton className="h-20" />
          )}
        </BentoCard>

        <BentoCard
          span={8}
          title="My work"
          description="Open issues assigned to you"
          action={
            <Button asChild size="sm" variant="secondary">
              <Link href={workspacePath(organization.slug, '/my-issues')}>View all</Link>
            </Button>
          }
        >
          {myIssues.data && myIssues.data.items.length > 0 ? (
            <ul className="divide-y divide-divider">
              {myIssues.data.items.map((i) => (
                <li key={i.id} className="flex items-center gap-3 py-2 text-[13px]">
                  <span className="font-mono text-xs font-semibold text-muted-foreground">
                    {i.key}
                  </span>
                  <Link
                    href={workspacePath(organization.slug, `/issues/${i.key}`)}
                    className="min-w-0 flex-1 truncate font-semibold hover:underline"
                  >
                    {i.title}
                  </Link>
                  <span className="max-sm:hidden">
                    <IssuePriority priority={i.priority} />
                  </span>
                  <IssueStatusBadge status={i.status} />
                </li>
              ))}
            </ul>
          ) : myIssues.isPending ? (
            <Skeleton className="h-24" />
          ) : (
            <EmptyState
              icon={ListChecks}
              title="Nothing assigned to you"
              description="Issues assigned to you show here with their priority and status."
            />
          )}
        </BentoCard>
        <BentoCard
          span={4}
          title="What you can do"
          description={`As ${ROLE_LABELS[organization.role]}`}
        >
          <ul className="space-y-2.5 text-[13px]">
            {abilities.map(({ permission, label }) => {
              const allowed = can(permission);
              return (
                <li key={permission} className="flex items-center gap-2.5">
                  {allowed ? (
                    <Check className="size-4 text-success" aria-label="Allowed" />
                  ) : (
                    <Minus className="size-4 text-subtle" aria-label="Not allowed" />
                  )}
                  <span className={allowed ? '' : 'text-subtle'}>{label}</span>
                </li>
              );
            })}
          </ul>
        </BentoCard>

        <BentoCard
          span={8}
          title="Recent activity"
          description="The latest changes in this workspace"
        >
          {!data ? (
            <div className="space-y-3">
              <Skeleton className="h-4 w-4/5" />
              <Skeleton className="h-4 w-3/5" />
              <Skeleton className="h-4 w-2/3" />
            </div>
          ) : data.recentActivity === null ? (
            <EmptyState
              icon={ScrollText}
              title="Activity is visible to owners and admins"
              description="Ask an admin if you need to know what changed."
            />
          ) : (
            <ul className="divide-y divide-divider">
              {data.recentActivity.map((a) => (
                <li key={a.id} className="flex items-start gap-3 py-2.5 first:pt-0 last:pb-0">
                  <Avatar name={a.actor?.name ?? '?'} size="sm" />
                  <p className="min-w-0 flex-1 text-[13px]">
                    <span className="font-semibold">{a.actor?.name ?? 'Former member'}</span>{' '}
                    {describeActivity(a)}
                  </p>
                  <time
                    dateTime={a.createdAt}
                    className="shrink-0 text-xs text-subtle tabular-nums"
                  >
                    {formatDateTime(a.createdAt, organization.timezone)}
                  </time>
                </li>
              ))}
            </ul>
          )}
        </BentoCard>
        <BentoCard
          span={4}
          title="Projects"
          action={
            <Button variant="ghost" size="sm" asChild>
              <Link href={workspacePath(organization.slug, '/projects')}>View all</Link>
            </Button>
          }
        >
          {!data ? (
            <Skeleton className="h-24" />
          ) : data.recentProjects.length === 0 ? (
            <EmptyState
              icon={FolderKanban}
              title="No projects yet"
              description="Projects group issues, people and deadlines."
              className="py-4"
            />
          ) : (
            <>
              <p className="mb-3 text-[13px] text-muted-foreground tabular-nums">
                {data.projectCount} active {data.projectCount === 1 ? 'project' : 'projects'}
              </p>
              <ul className="space-y-2">
                {data.recentProjects.map((p) => (
                  <li key={p.id}>
                    <Link
                      href={workspacePath(organization.slug, `/projects/${p.id}`)}
                      className="flex items-center gap-2 rounded-input px-2 py-1.5 text-[13px] hover:bg-hover"
                    >
                      <span className="font-mono text-xs font-semibold text-muted-foreground">
                        {p.key}
                      </span>
                      <span className="truncate font-semibold">{p.name}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </>
          )}
        </BentoCard>

        <BentoCard span={12} title="Upcoming deadlines">
          <EmptyState
            icon={CalendarClock}
            title="No deadlines coming up"
            description="Due dates on issues show here, with the assignee and project."
          />
        </BentoCard>
      </BentoGrid>
    </PageContainer>
  );
}
