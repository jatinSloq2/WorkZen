'use client';

import { useQuery } from '@tanstack/react-query';
import { ROLE_SUMMARIES } from '@work/shared';
import { ArrowLeft, Building2, Pencil, UserRound, Users } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { BentoCard, BentoGrid } from '@/components/layout/bento';
import { PageContainer, PageHeader } from '@/components/layout/page';
import { EmptyState, LoadingState } from '@/components/layout/states';
import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useMe } from '@/features/auth/hooks';
import { RoleBadge } from '@/features/members/role-badge';
import { workspacePath } from '@/features/navigation/nav';
import { useOrg } from '@/features/organizations/org-context';
import { peopleApi } from '@/features/people/api';
import { CapacityCard } from '@/features/people/capacity-card';
import { EditProfileDialog } from '@/features/people/edit-profile-dialog';
import { ApiError } from '@/lib/api-client';
import { formatDate } from '@/lib/format';

export function PersonScreen() {
  const { memberId } = useParams<{ memberId: string }>();
  const { organization } = useOrg();
  const { data: me } = useMe();
  const [editing, setEditing] = useState(false);

  const person = useQuery({
    queryKey: ['person', organization.id, memberId],
    queryFn: () => peopleApi.get(organization.id, memberId),
    retry: (count, err) => !(err instanceof ApiError && err.status === 404) && count < 2,
  });
  const back = workspacePath(organization.slug, '/people');

  if (person.isPending) return <LoadingState label="Loading profile" />;
  if (person.isError) {
    const missing = person.error instanceof ApiError && person.error.status === 404;
    return (
      <PageContainer>
        <EmptyState
          title={missing ? 'This person is not in the workspace' : 'We couldn’t load this profile'}
          action={
            missing ? (
              <Button asChild>
                <Link href={back}>Back to people</Link>
              </Button>
            ) : (
              <Button onClick={() => person.refetch()}>Try again</Button>
            )
          }
        />
      </PageContainer>
    );
  }

  const p = person.data;
  const isMe = p.userId === me?.id;
  return (
    <PageContainer>
      <Link
        href={back}
        className="inline-flex items-center gap-1.5 text-[13px] text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" aria-hidden /> All people
      </Link>
      <PageHeader
        title={
          <span className="flex items-center gap-3">
            <Avatar name={p.name} size="lg" />
            <span className="min-w-0 truncate">{p.name}</span>
            {isMe && <Badge>You</Badge>}
          </span>
        }
        description={p.designation ?? 'No designation set'}
        actions={
          p.access.editProfile && (
            <Button variant="secondary" onClick={() => setEditing(true)}>
              <Pencil className="size-4" aria-hidden /> Edit profile
            </Button>
          )
        }
      />

      <BentoGrid>
        <BentoCard span={4} variant="neo" title="Role">
          <div className="space-y-2">
            <RoleBadge role={p.role} />
            <p className="text-[13px] text-muted-foreground">{ROLE_SUMMARIES[p.role]}</p>
            <p className="text-xs text-subtle">
              Joined {formatDate(p.joinedAt, organization.timezone)}
            </p>
            {p.email && <p className="truncate text-xs text-muted-foreground">{p.email}</p>}
          </div>
        </BentoCard>

        <BentoCard span={4} title="Position">
          <dl className="space-y-3 text-[13px]">
            <div>
              <dt className="flex items-center gap-1.5 text-xs text-subtle">
                <Building2 className="size-3.5" aria-hidden /> Department
              </dt>
              <dd className="font-semibold">{p.department?.name ?? 'None'}</dd>
            </div>
            <div>
              <dt className="flex items-center gap-1.5 text-xs text-subtle">
                <UserRound className="size-3.5" aria-hidden /> Reports to
              </dt>
              <dd className="font-semibold">
                {p.reportingManager ? (
                  <Link
                    href={workspacePath(organization.slug, `/people/${p.reportingManager.id}`)}
                    className="hover:underline"
                  >
                    {p.reportingManager.name}
                  </Link>
                ) : (
                  'No one'
                )}
              </dd>
            </div>
          </dl>
        </BentoCard>

        <BentoCard span={4} title="Skills">
          {p.skills.length === 0 ? (
            <p className="text-[13px] text-muted-foreground">No skills listed.</p>
          ) : (
            <ul className="flex flex-wrap gap-1.5">
              {p.skills.map((s) => (
                <li key={s}>
                  <Badge className="py-1 text-xs">{s}</Badge>
                </li>
              ))}
            </ul>
          )}
        </BentoCard>

        <BentoCard span={12} title="Teams" description="Where they work with others">
          {p.teams.length === 0 ? (
            <EmptyState icon={Users} title="Not in any team yet" className="py-6" />
          ) : (
            <ul className="flex flex-wrap gap-2">
              {p.teams.map((t) => (
                <li key={t.id}>
                  <Link
                    href={workspacePath(organization.slug, `/teams/${t.id}`)}
                    className="inline-flex items-center gap-2 rounded-card border border-border px-3 py-2 text-[13px] font-semibold transition-colors hover:border-border-strong hover:bg-hover"
                  >
                    {t.name}
                    {t.role === 'lead' && <Badge tone="primary">Lead</Badge>}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </BentoCard>

        {p.access.viewCapacity && <CapacityCard memberId={p.id} name={p.name} />}
      </BentoGrid>

      {p.access.editProfile && (
        <EditProfileDialog
          key={`${p.designation}|${p.skills.join(',')}|${p.department?.id}|${p.reportingManager?.id}`}
          open={editing}
          onOpenChange={setEditing}
          person={p}
        />
      )}
    </PageContainer>
  );
}
