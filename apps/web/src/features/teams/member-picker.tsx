'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { MemberDto } from '@work/shared';
import { Check } from 'lucide-react';
import { useState } from 'react';
import { Avatar } from '@/components/ui/avatar';
import { ScrollArea } from '@/components/ui/scroll-area';
import { SearchInput } from '@/components/ui/search-input';
import { membersApi } from '@/features/members/api';
import { RoleBadge } from '@/features/members/role-badge';
import { useOrg } from '@/features/organizations/org-context';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import { cn } from '@/lib/utils';

/** Search the workspace's members and pick one. Shows the first few matches, so it scales to any size. */
export function MemberPicker({
  value,
  onChange,
  excludeIds = [],
  isDisabled,
  label = 'Search members',
}: {
  value: string | null;
  onChange: (member: MemberDto) => void;
  excludeIds?: string[];
  /** Returns a reason when the member cannot be chosen, which is shown beside them. */
  isDisabled?: (member: MemberDto) => string | null;
  label?: string;
}) {
  const { organization } = useOrg();
  const [search, setSearch] = useState('');
  const q = useDebouncedValue(search.trim(), 250);
  const results = useQuery({
    queryKey: ['members', organization.id, 'picker', q],
    queryFn: () =>
      membersApi.list(organization.id, { q: q || undefined, pageSize: 8, sort: 'name' }),
    placeholderData: keepPreviousData,
  });
  const items = (results.data?.items ?? []).filter((m) => !excludeIds.includes(m.id));

  return (
    <div className="space-y-2">
      <SearchInput label={label} placeholder="Search by name" value={search} onChange={setSearch} />
      <ScrollArea className="rounded-input border border-border" viewportClassName="max-h-60">
        <ul aria-label="Members" className="divide-y divide-divider">
          {results.isPending && <li className="p-3 text-[13px] text-muted-foreground">Loading…</li>}
          {results.isError && (
            <li className="p-3 text-[13px] text-danger">Couldn’t load members.</li>
          )}
          {!results.isPending && !results.isError && items.length === 0 && (
            <li className="p-3 text-[13px] text-muted-foreground">
              {q ? 'No one matches that.' : 'Everyone is already in this team.'}
            </li>
          )}
          {items.map((m) => {
            const reason = isDisabled?.(m) ?? null;
            const selected = value === m.id;
            return (
              <li key={m.id}>
                <button
                  type="button"
                  disabled={reason !== null}
                  aria-pressed={selected}
                  onClick={() => onChange(m)}
                  className={cn(
                    'flex w-full items-center gap-3 px-3 py-2 text-left text-[13px] transition-colors',
                    'hover:bg-hover focus-visible:bg-hover disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent',
                    selected && 'bg-primary/10',
                  )}
                >
                  <Avatar name={m.name} size="sm" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{m.name}</span>
                    {reason && (
                      <span className="block truncate text-xs text-muted-foreground">{reason}</span>
                    )}
                  </span>
                  <RoleBadge role={m.role} />
                  {selected && <Check className="size-4 text-success" aria-label="Selected" />}
                </button>
              </li>
            );
          })}
        </ul>
      </ScrollArea>
    </div>
  );
}
