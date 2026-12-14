'use client';

import {
  canLeadTeam,
  TEAM_ROLE_LABELS,
  type MemberDto,
  type TeamDetailDto,
  type TeamRole,
} from '@work/shared';
import { useState } from 'react';
import { toast } from 'sonner';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { useOrg } from '@/features/organizations/org-context';
import { ApiError } from '@/lib/api-client';
import { teamsApi } from './api';
import { useRefreshTeams } from './hooks';
import { MemberPicker } from './member-picker';

export function AddTeamMemberDialog({
  open,
  onOpenChange,
  team,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  team: TeamDetailDto;
}) {
  const { organization } = useOrg();
  const refresh = useRefreshTeams(organization.id);
  const [chosen, setChosen] = useState<MemberDto | null>(null);
  const [role, setRole] = useState<TeamRole>('member');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();

  function close(next: boolean) {
    if (!next) {
      setChosen(null);
      setRole('member');
      setError(undefined);
    }
    onOpenChange(next);
  }

  async function submit() {
    if (!chosen) return;
    setPending(true);
    setError(undefined);
    try {
      await teamsApi.addMember(organization.id, team.id, { memberId: chosen.id, role });
      toast.success(`${chosen.name} joined ${team.name}`);
      refresh();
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
          <DialogTitle>Add to {team.name}</DialogTitle>
          <DialogDescription>
            Anyone in the workspace can join a team, and people can be in several teams.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          {error && <Alert variant="error">{error}</Alert>}
          <MemberPicker
            value={chosen?.id ?? null}
            onChange={setChosen}
            excludeIds={team.members.map((m) => m.memberId)}
            isDisabled={(m) =>
              role === 'lead' && !canLeadTeam(m.role)
                ? 'Only team leads, admins and owners can lead'
                : null
            }
          />
          {team.canAdminister && (
            <div className="space-y-1.5">
              <Label htmlFor="team-role">Role in the team</Label>
              <Select
                id="team-role"
                value={role}
                onChange={(e) => {
                  const next = e.target.value as TeamRole;
                  setRole(next);
                  if (next === 'lead' && chosen && !canLeadTeam(chosen.role)) setChosen(null);
                }}
              >
                {(['member', 'lead'] as const).map((r) => (
                  <option key={r} value={r}>
                    {TEAM_ROLE_LABELS[r]}
                  </option>
                ))}
              </Select>
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => close(false)} disabled={pending}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={!chosen} loading={pending}>
            Add to team
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
