'use client';

import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  assignableRoles,
  canManageRole,
  ROLE_LABELS,
  ROLES,
  type MemberDto,
  type Role,
} from '@work/shared';
import { Crown, KeyRound, LogOut, MoreHorizontal, UserMinus, UserRoundX, Users } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { EmptyState } from '@/components/layout/states';
import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DataTable, type Column, type SortState } from '@/components/ui/data-table';
import { ConfirmationDialog } from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Pagination } from '@/components/ui/pagination';
import { SearchInput } from '@/components/ui/search-input';
import { SelectField } from '@/components/ui/select';
import { useMe } from '@/features/auth/hooks';
import { ORGS_KEY, overviewKey } from '@/features/organizations/hooks';
import { useOrg } from '@/features/organizations/org-context';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import { formatDate } from '@/lib/format';
import { useRouter } from 'next/navigation';
import { membersApi } from './api';
import { OffboardDialog } from './offboard-dialog';
import { RoleBadge } from './role-badge';
import { TwoFactorResetDialog } from './two-factor-reset-dialog';

const PAGE_SIZE = 25;
type Pending = { kind: 'remove' | 'transfer' | 'leave'; member: MemberDto } | null;

export function MembersTab() {
  const { organization } = useOrg();
  const { data: me } = useMe();
  const router = useRouter();
  const queryClient = useQueryClient();
  const myRole = organization.role;

  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [role, setRole] = useState<Role | ''>('');
  const [sort, setSort] = useState<SortState>({ key: 'name', order: 'asc' });
  const [pending, setPending] = useState<Pending>(null);
  // Phase 13B
  const [offboarding, setOffboarding] = useState<MemberDto | null>(null);
  const [resetting, setResetting] = useState<MemberDto | null>(null);
  const canAdminister = myRole === 'owner' || myRole === 'admin';
  const q = useDebouncedValue(search.trim());

  const query = {
    page,
    pageSize: PAGE_SIZE,
    q: q || undefined,
    role: role || undefined,
    sort: sort.key as 'name',
    order: sort.order,
  };
  const members = useQuery({
    queryKey: ['members', organization.id, query],
    queryFn: () => membersApi.list(organization.id, query),
    placeholderData: keepPreviousData,
  });

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['members', organization.id] });
    void queryClient.invalidateQueries({ queryKey: overviewKey(organization.id) });
  };
  const fail = (err: unknown) =>
    toast.error(err instanceof Error ? err.message : 'Something went wrong');

  const changeRole = useMutation({
    mutationFn: (v: { member: MemberDto; role: Role }) =>
      membersApi.changeRole(organization.id, v.member.id, v.role),
    onSuccess: (_, v) => {
      toast.success(`${v.member.name} is now ${ROLE_LABELS[v.role]}`);
      refresh();
    },
    onError: fail,
  });

  async function confirm() {
    if (!pending) return;
    const { kind, member } = pending;
    if (kind === 'transfer') {
      await membersApi.transferOwnership(organization.id, member.id);
      toast.success(`${member.name} is now the owner`);
      await queryClient.invalidateQueries({ queryKey: ORGS_KEY });
    } else {
      await membersApi.remove(organization.id, member.id);
      if (kind === 'leave') {
        toast.success(`You left ${organization.name}`);
        await queryClient.invalidateQueries({ queryKey: ORGS_KEY });
        router.replace('/');
        return;
      }
      toast.success(`${member.name} was removed`);
    }
    refresh();
  }

  const roles = assignableRoles(myRole);
  const columns: Column<MemberDto>[] = [
    {
      key: 'member',
      header: 'Member',
      sortKey: 'name',
      cell: (m) => (
        <div className="flex min-w-0 items-center gap-3">
          <Avatar name={m.name} />
          <div className="min-w-0">
            <p className="truncate font-semibold">
              {m.name}
              {m.userId === me?.id && (
                <Badge className="ml-2 align-middle" tone="neutral">
                  You
                </Badge>
              )}
            </p>
            {m.email && <p className="truncate text-xs text-muted-foreground">{m.email}</p>}
          </div>
        </div>
      ),
    },
    { key: 'role', header: 'Role', sortKey: 'role', cell: (m) => <RoleBadge role={m.role} /> },
    {
      key: 'joined',
      header: 'Joined',
      sortKey: 'joined',
      hideBelow: 'md',
      cell: (m) => (
        <span className="tabular-nums">{formatDate(m.joinedAt, organization.timezone)}</span>
      ),
    },
    {
      key: 'actions',
      header: <span className="sr-only">Actions</span>,
      align: 'right',
      cell: (m) => {
        const isMe = m.userId === me?.id;
        const manageable = !isMe && canManageRole(myRole, m.role);
        const canLeave = isMe && m.role !== 'owner';
        const canTransfer = myRole === 'owner' && !isMe;
        if (!manageable && !canLeave && !canTransfer) return null;
        return (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${m.name}`}>
                <MoreHorizontal className="size-4" aria-hidden />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              {manageable && (
                <>
                  <DropdownMenuLabel>Change role</DropdownMenuLabel>
                  <DropdownMenuRadioGroup
                    value={m.role}
                    onValueChange={(next) => changeRole.mutate({ member: m, role: next as Role })}
                  >
                    {roles.map((r) => (
                      <DropdownMenuRadioItem key={r} value={r}>
                        {ROLE_LABELS[r]}
                      </DropdownMenuRadioItem>
                    ))}
                  </DropdownMenuRadioGroup>
                  <DropdownMenuSeparator />
                </>
              )}
              {canTransfer && (
                <DropdownMenuItem onSelect={() => setPending({ kind: 'transfer', member: m })}>
                  <Crown className="size-4" aria-hidden /> Transfer ownership
                </DropdownMenuItem>
              )}
              {manageable && canAdminister && (
                <DropdownMenuItem onSelect={() => setResetting(m)}>
                  <KeyRound className="size-4" aria-hidden /> Reset two-factor
                </DropdownMenuItem>
              )}
              {manageable && canAdminister && (
                <DropdownMenuItem destructive onSelect={() => setOffboarding(m)}>
                  <UserRoundX className="size-4" aria-hidden /> Offboard
                </DropdownMenuItem>
              )}
              {manageable && (
                <DropdownMenuItem
                  destructive
                  onSelect={() => setPending({ kind: 'remove', member: m })}
                >
                  <UserMinus className="size-4" aria-hidden /> Remove from workspace
                </DropdownMenuItem>
              )}
              {canLeave && (
                <DropdownMenuItem
                  destructive
                  onSelect={() => setPending({ kind: 'leave', member: m })}
                >
                  <LogOut className="size-4" aria-hidden /> Leave workspace
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        );
      },
    },
  ];

  const filtered = Boolean(q || role);
  return (
    <>
      <div className="flex flex-wrap items-center gap-3 p-4">
        <SearchInput
          label="Search members"
          placeholder={
            myRole === 'owner' || myRole === 'admin' ? 'Search by name or email' : 'Search by name'
          }
          value={search}
          onChange={(v) => {
            setSearch(v);
            setPage(1);
          }}
          className="w-full sm:w-72"
        />
        <SelectField
          aria-label="Filter by role"
          value={role}
          onValueChange={(v) => {
            setRole(v as Role | '');
            setPage(1);
          }}
          className="w-full sm:w-44"
          options={[
            { value: '', label: 'All roles' },
            ...ROLES.map((r) => ({ value: r, label: ROLE_LABELS[r] })),
          ]}
        />
      </div>

      {members.isError ? (
        <EmptyState
          title="We couldn’t load the members"
          action={<Button onClick={() => members.refetch()}>Try again</Button>}
        />
      ) : (
        <DataTable
          caption="Workspace members"
          columns={columns}
          rows={members.data?.items ?? []}
          getRowId={(m) => m.id}
          loading={members.isPending}
          sort={sort}
          onSortChange={(s) => {
            setSort(s);
            setPage(1);
          }}
          empty={
            <EmptyState
              icon={Users}
              title={filtered ? 'No members match' : 'No members yet'}
              description={filtered ? 'Try a different search or role.' : undefined}
            />
          }
        />
      )}

      {members.data && (
        <Pagination
          page={page}
          pageSize={PAGE_SIZE}
          total={members.data.total}
          onPageChange={setPage}
        />
      )}

      <ConfirmationDialog
        open={pending !== null}
        onOpenChange={(open) => !open && setPending(null)}
        destructive={pending?.kind !== 'transfer'}
        title={
          pending?.kind === 'transfer'
            ? `Make ${pending.member.name} the owner?`
            : pending?.kind === 'leave'
              ? `Leave ${organization.name}?`
              : `Remove ${pending?.member.name}?`
        }
        description={
          pending?.kind === 'transfer'
            ? 'They get full control, including billing. You become an admin. Only the new owner can undo this.'
            : pending?.kind === 'leave'
              ? 'You lose access to this workspace until someone invites you again.'
              : 'They lose access to this workspace at once. You can invite them again later.'
        }
        confirmLabel={
          pending?.kind === 'transfer'
            ? 'Transfer ownership'
            : pending?.kind === 'leave'
              ? 'Leave workspace'
              : 'Remove member'
        }
        onConfirm={confirm}
      />
      <OffboardDialog
        member={offboarding}
        open={offboarding !== null}
        onOpenChange={(open) => !open && setOffboarding(null)}
      />
      <TwoFactorResetDialog
        member={resetting}
        open={resetting !== null}
        onOpenChange={(open) => !open && setResetting(null)}
      />
    </>
  );
}
