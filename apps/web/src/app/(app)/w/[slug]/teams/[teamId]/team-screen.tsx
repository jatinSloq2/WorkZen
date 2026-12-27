'use client';

import { useQuery } from '@tanstack/react-query';
import { ROLE_LABELS, TEAM_ROLE_LABELS, type TeamMemberDto, type TeamRole } from '@work/shared';
import {
  ArrowLeft,
  Building2,
  MoreHorizontal,
  Pencil,
  Trash2,
  UserMinus,
  UserPlus,
  Crown,
} from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { PageContainer, PageHeader } from '@/components/layout/page';
import { EmptyState, LoadingState } from '@/components/layout/states';
import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { DataTable, type Column } from '@/components/ui/data-table';
import { ConfirmationDialog } from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { TeamChatButton } from '@/features/chat/team-chat-button';
import { RoleBadge } from '@/features/members/role-badge';
import { workspacePath } from '@/features/navigation/nav';
import { useOrg } from '@/features/organizations/org-context';
import { teamsApi } from '@/features/teams/api';
import { AddTeamMemberDialog } from '@/features/teams/add-team-member-dialog';
import { teamKey, useRefreshTeams } from '@/features/teams/hooks';
import { TeamFormDialog } from '@/features/teams/team-form-dialog';
import { ApiError } from '@/lib/api-client';
import { canLeadTeam } from '@work/shared';

export function TeamScreen() {
  const { teamId } = useParams<{ teamId: string }>();
  const { organization } = useOrg();
  const router = useRouter();
  const refresh = useRefreshTeams(organization.id);
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [removing, setRemoving] = useState<TeamMemberDto | null>(null);

  const team = useQuery({
    queryKey: teamKey(organization.id, teamId),
    queryFn: () => teamsApi.get(organization.id, teamId),
    retry: (count, err) => !(err instanceof ApiError && err.status === 404) && count < 2,
  });
  const back = workspacePath(organization.slug, '/teams');

  if (team.isPending) return <LoadingState label="Loading team" />;
  if (team.isError) {
    const missing = team.error instanceof ApiError && team.error.status === 404;
    return (
      <PageContainer>
        <EmptyState
          title={missing ? 'This team does not exist' : 'We couldn’t load this team'}
          description={missing ? 'It may have been deleted.' : undefined}
          action={
            missing ? (
              <Button asChild>
                <Link href={back}>Back to teams</Link>
              </Button>
            ) : (
              <Button onClick={() => team.refetch()}>Try again</Button>
            )
          }
        />
      </PageContainer>
    );
  }

  const t = team.data;
  const fail = (err: unknown) =>
    toast.error(err instanceof Error ? err.message : 'Something went wrong');
  const changeRole = async (m: TeamMemberDto, role: TeamRole) => {
    try {
      await teamsApi.changeRole(organization.id, t.id, m.memberId, role);
      toast.success(
        role === 'lead' ? `${m.name} now leads ${t.name}` : `${m.name} is no longer a lead`,
      );
      refresh();
    } catch (err) {
      fail(err);
    }
  };

  const columns: Column<TeamMemberDto>[] = [
    {
      key: 'person',
      header: 'Person',
      cell: (m) => (
        <Link
          href={workspacePath(organization.slug, `/people/${m.memberId}`)}
          className="flex min-w-0 items-center gap-3 hover:underline"
        >
          <Avatar name={m.name} />
          <span className="min-w-0">
            <span className="block truncate font-semibold">{m.name}</span>
            <span className="block truncate text-xs text-muted-foreground">
              {m.designation ?? m.email ?? ROLE_LABELS[m.role]}
            </span>
          </span>
        </Link>
      ),
    },
    {
      key: 'teamRole',
      header: 'In this team',
      cell: (m) =>
        m.teamRole === 'lead' ? (
          <Badge tone="primary">
            <Crown className="size-3" aria-hidden /> {TEAM_ROLE_LABELS.lead}
          </Badge>
        ) : (
          <span className="text-muted-foreground">{TEAM_ROLE_LABELS.member}</span>
        ),
    },
    {
      key: 'role',
      header: 'Workspace role',
      hideBelow: 'md',
      cell: (m) => <RoleBadge role={m.role} />,
    },
    {
      key: 'actions',
      header: <span className="sr-only">Actions</span>,
      align: 'right',
      cell: (m) => {
        const canRemove = t.canManage && (m.teamRole === 'member' || t.canAdminister);
        const canToggleLead = t.canAdminister && (m.teamRole === 'lead' || canLeadTeam(m.role));
        if (!canRemove && !canToggleLead) return null;
        return (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${m.name}`}>
                <MoreHorizontal className="size-4" aria-hidden />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              {canToggleLead && (
                <DropdownMenuItem
                  onSelect={() => changeRole(m, m.teamRole === 'lead' ? 'member' : 'lead')}
                >
                  <Crown className="size-4" aria-hidden />
                  {m.teamRole === 'lead' ? 'Remove as lead' : 'Make team lead'}
                </DropdownMenuItem>
              )}
              {canRemove && (
                <DropdownMenuItem destructive onSelect={() => setRemoving(m)}>
                  <UserMinus className="size-4" aria-hidden /> Remove from team
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        );
      },
    },
  ];

  return (
    <PageContainer>
      <Link
        href={back}
        className="inline-flex items-center gap-1.5 text-[13px] text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" aria-hidden /> All teams
      </Link>
      <PageHeader
        title={t.name}
        description={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {t.department && (
              <span className="inline-flex items-center gap-1.5">
                <Building2 className="size-3.5" aria-hidden /> {t.department.name}
              </span>
            )}
            <span>{t.description ?? 'No description yet.'}</span>
          </span>
        }
        actions={
          <>
            {(t.isMember || organization.role === 'owner' || organization.role === 'admin') && <TeamChatButton teamId={t.id} />}
            {t.canManage && (
              <Button variant="secondary" onClick={() => setEditing(true)}>
                <Pencil className="size-4" aria-hidden /> Edit
              </Button>
            )}
            {t.canAdminister && (
              <Button variant="destructive-ghost" onClick={() => setDeleting(true)}>
                <Trash2 className="size-4" aria-hidden /> Delete
              </Button>
            )}
            {t.canManage && (
              <Button onClick={() => setAdding(true)}>
                <UserPlus className="size-4" aria-hidden /> Add people
              </Button>
            )}
          </>
        }
      />

      <Card>
        <DataTable
          caption={`Members of ${t.name}`}
          columns={columns}
          rows={t.members}
          getRowId={(m) => m.memberId}
          empty={
            <EmptyState
              icon={UserPlus}
              title="No one is in this team yet"
              description={
                t.canManage ? 'Add people so work can be assigned to the team.' : undefined
              }
            />
          }
        />
      </Card>

      {t.canManage && (
        <TeamFormDialog
          key={`${t.id}-${t.name}-${t.description}-${t.department?.id}`}
          open={editing}
          onOpenChange={setEditing}
          team={t}
        />
      )}
      {t.canManage && <AddTeamMemberDialog open={adding} onOpenChange={setAdding} team={t} />}
      <ConfirmationDialog
        open={removing !== null}
        onOpenChange={(o) => !o && setRemoving(null)}
        title={`Remove ${removing?.name} from ${t.name}?`}
        description="They stay in the workspace and in any other teams."
        confirmLabel="Remove from team"
        onConfirm={async () => {
          await teamsApi.removeMember(organization.id, t.id, removing!.memberId);
          toast.success(`${removing!.name} was removed from the team`);
          refresh();
        }}
      />
      <ConfirmationDialog
        open={deleting}
        onOpenChange={setDeleting}
        title={`Delete ${t.name}?`}
        description="The team is removed. Its people stay in the workspace."
        confirmLabel="Delete team"
        onConfirm={async () => {
          await teamsApi.remove(organization.id, t.id);
          toast.success('Team deleted');
          refresh();
          router.replace(back);
        }}
      />
    </PageContainer>
  );
}
