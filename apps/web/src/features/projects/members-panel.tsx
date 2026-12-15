'use client';

import { useQuery } from '@tanstack/react-query';
import type { MemberDto, ProjectDetailDto, ProjectMemberDto, ProjectTeamDto } from '@work/shared';
import { Lock, MoreHorizontal, Trash2, UserPlus, Users } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { toast } from 'sonner';
import { EmptyState } from '@/components/layout/states';
import { Alert } from '@/components/ui/alert';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { DataTable, type Column } from '@/components/ui/data-table';
import {
  ConfirmationDialog,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Label } from '@/components/ui/label';
import { SelectField } from '@/components/ui/select';
import { RoleBadge } from '@/features/members/role-badge';
import { workspacePath } from '@/features/navigation/nav';
import { useOrg } from '@/features/organizations/org-context';
import { teamsApi } from '@/features/teams/api';
import { MemberPicker } from '@/features/teams/member-picker';
import { ApiError } from '@/lib/api-client';
import { projectsApi } from './api';
import { useProjectCache } from './hooks';

function AddMemberDialog({
  open,
  onOpenChange,
  project,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  project: ProjectDetailDto;
}) {
  const { organization } = useOrg();
  const cache = useProjectCache(organization.id);
  const [chosen, setChosen] = useState<MemberDto | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();

  function close(next: boolean) {
    if (!next) {
      setChosen(null);
      setError(undefined);
    }
    onOpenChange(next);
  }

  async function submit() {
    if (!chosen) return;
    setPending(true);
    setError(undefined);
    try {
      cache.set(await projectsApi.addMember(organization.id, project.id, { memberId: chosen.id }));
      toast.success(`${chosen.name} was added to ${project.name}`);
      close(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Try again.');
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add to {project.name}</DialogTitle>
          <DialogDescription>
            {project.visibility === 'private'
              ? 'This project is private. Adding someone lets them see it.'
              : 'Added people show on the project. Everyone in the workspace can already see it.'}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          {error && <Alert variant="error">{error}</Alert>}
          <MemberPicker
            value={chosen?.id ?? null}
            onChange={setChosen}
            excludeIds={project.members.map((m) => m.memberId)}
          />
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => close(false)} disabled={pending}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={!chosen} loading={pending}>
            Add person
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function AddTeamDialog({
  open,
  onOpenChange,
  project,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  project: ProjectDetailDto;
}) {
  const { organization } = useOrg();
  const cache = useProjectCache(organization.id);
  const [teamId, setTeamId] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const teams = useQuery({
    queryKey: ['teams', organization.id, 'options'],
    queryFn: () => teamsApi.list(organization.id, { page: 1, pageSize: 100 }),
    enabled: open,
  });
  const taken = new Set(project.teams.map((t) => t.id));
  const options = (teams.data?.items ?? [])
    .filter((t) => !taken.has(t.id))
    .map((t) => ({ value: t.id, label: `${t.name} (${t.memberCount})` }));

  function close(next: boolean) {
    if (!next) {
      setTeamId('');
      setError(undefined);
    }
    onOpenChange(next);
  }

  async function submit() {
    setPending(true);
    setError(undefined);
    try {
      cache.set(await projectsApi.addTeam(organization.id, project.id, { teamId }));
      toast.success('Team added');
      close(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Try again.');
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add a team to {project.name}</DialogTitle>
          <DialogDescription>
            Everyone in the team is part of the project, now and as the team changes.
            {project.visibility === 'private' && ' They can see this private project.'}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          {error && <Alert variant="error">{error}</Alert>}
          <div className="space-y-1.5">
            <Label htmlFor="project-team">Team</Label>
            <SelectField
              id="project-team"
              value={teamId}
              onValueChange={setTeamId}
              placeholder={
                teams.isPending
                  ? 'Loading…'
                  : options.length
                    ? 'Choose a team'
                    : 'No teams left to add'
              }
              options={options}
              disabled={options.length === 0}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => close(false)} disabled={pending}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={!teamId} loading={pending}>
            Add team
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** The Members tab: people added directly, and teams whose members are all part of the project. */
export function MembersPanel({ project }: { project: ProjectDetailDto }) {
  const { organization } = useOrg();
  const cache = useProjectCache(organization.id);
  const editable = project.access.canManage && !project.archivedAt;
  const [addingMember, setAddingMember] = useState(false);
  const [addingTeam, setAddingTeam] = useState(false);
  const [removingMember, setRemovingMember] = useState<ProjectMemberDto | null>(null);
  const [removingTeam, setRemovingTeam] = useState<ProjectTeamDto | null>(null);

  const columns: Column<ProjectMemberDto>[] = [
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
              {m.designation ?? m.email ?? ''}
            </span>
          </span>
        </Link>
      ),
    },
    {
      key: 'role',
      header: 'Workspace role',
      hideBelow: 'sm',
      cell: (m) => <RoleBadge role={m.role} />,
    },
    {
      key: 'actions',
      header: <span className="sr-only">Actions</span>,
      align: 'right',
      cell: (m) =>
        editable ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${m.name}`}>
                <MoreHorizontal className="size-4" aria-hidden />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem destructive onSelect={() => setRemovingMember(m)}>
                <Trash2 className="size-4" aria-hidden /> Remove from project
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null,
    },
  ];

  return (
    <div className="space-y-6">
      {project.visibility === 'private' && (
        <Alert variant="info">
          <span className="flex items-start gap-2">
            <Lock className="mt-0.5 size-4 shrink-0" aria-hidden />
            Private project. Only its owner, manager, the people and teams below, and workspace
            owners and admins can see it.
          </span>
        </Alert>
      )}

      <Card>
        <div className="flex items-center justify-between gap-3 p-4">
          <div>
            <h2 className="text-base font-semibold">People</h2>
            <p className="text-[13px] text-muted-foreground">Added to this project directly.</p>
          </div>
          {editable && (
            <Button onClick={() => setAddingMember(true)}>
              <UserPlus className="size-4" aria-hidden /> Add people
            </Button>
          )}
        </div>
        <DataTable
          caption={`People in ${project.name}`}
          columns={columns}
          rows={project.members}
          getRowId={(m) => m.memberId}
          empty={
            <EmptyState
              icon={UserPlus}
              title="No one added directly"
              description="The owner and manager are always part of the project."
            />
          }
        />
      </Card>

      <Card>
        <div className="flex items-center justify-between gap-3 p-4">
          <div>
            <h2 className="text-base font-semibold">Teams</h2>
            <p className="text-[13px] text-muted-foreground">
              Every member of these teams is part of the project.
            </p>
          </div>
          {editable && (
            <Button variant="secondary" onClick={() => setAddingTeam(true)}>
              <Users className="size-4" aria-hidden /> Add a team
            </Button>
          )}
        </div>
        {project.teams.length === 0 ? (
          <EmptyState icon={Users} title="No teams on this project" className="pb-8" />
        ) : (
          <ul className="divide-y divide-divider border-t border-divider">
            {project.teams.map((t) => (
              <li
                key={t.id}
                className="flex items-center justify-between gap-3 px-4 py-3 text-[13px]"
              >
                <Link
                  href={workspacePath(organization.slug, `/teams/${t.id}`)}
                  className="min-w-0 hover:underline"
                >
                  <span className="font-semibold">{t.name}</span>
                  <span className="ml-2 text-muted-foreground tabular-nums">
                    {t.memberCount} {t.memberCount === 1 ? 'person' : 'people'}
                  </span>
                </Link>
                {editable && (
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Remove ${t.name} from the project`}
                    onClick={() => setRemovingTeam(t)}
                  >
                    <Trash2 className="size-4" aria-hidden />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>

      {editable && (
        <>
          <AddMemberDialog open={addingMember} onOpenChange={setAddingMember} project={project} />
          <AddTeamDialog open={addingTeam} onOpenChange={setAddingTeam} project={project} />
          <ConfirmationDialog
            open={removingMember !== null}
            onOpenChange={(o) => !o && setRemovingMember(null)}
            title={`Remove ${removingMember?.name} from ${project.name}?`}
            description={
              project.visibility === 'private'
                ? 'They lose access to this private project, unless they reach it another way.'
                : 'They stay in the workspace.'
            }
            confirmLabel="Remove from project"
            onConfirm={async () => {
              cache.set(
                await projectsApi.removeMember(
                  organization.id,
                  project.id,
                  removingMember!.memberId,
                ),
              );
              toast.success('Removed from the project');
            }}
          />
          <ConfirmationDialog
            open={removingTeam !== null}
            onOpenChange={(o) => !o && setRemovingTeam(null)}
            title={`Remove ${removingTeam?.name} from ${project.name}?`}
            description="Its members leave the project unless they are added another way."
            confirmLabel="Remove team"
            onConfirm={async () => {
              cache.set(
                await projectsApi.removeTeam(organization.id, project.id, removingTeam!.id),
              );
              toast.success('Team removed');
            }}
          />
        </>
      )}
    </div>
  );
}
