'use client';

import type { MemberDto } from '@work/shared';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { MemberPicker } from '@/features/teams/member-picker';

/** Shows one chosen person with Change and Clear, and opens a member search when changing. */
export function PersonField({
  label,
  value,
  onChange,
  isDisabled,
  clearable = true,
  emptyText = 'No one',
  error,
}: {
  label: string;
  value: { id: string; name: string } | null;
  onChange: (value: { id: string; name: string } | null) => void;
  isDisabled?: (member: MemberDto) => string | null;
  clearable?: boolean;
  emptyText?: string;
  error?: string;
}) {
  const [changing, setChanging] = useState(false);
  return (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      {changing ? (
        <MemberPicker
          label={`Search for ${label.toLowerCase()}`}
          value={value?.id ?? null}
          isDisabled={isDisabled}
          onChange={(m) => {
            onChange({ id: m.id, name: m.name });
            setChanging(false);
          }}
        />
      ) : (
        <div className="flex items-center justify-between gap-3 rounded-input border border-border px-3 py-2 text-[13px]">
          <span className={value ? 'font-semibold' : 'text-muted-foreground'}>
            {value?.name ?? emptyText}
          </span>
          <span className="flex gap-1">
            {value && clearable && (
              <Button variant="ghost" size="sm" onClick={() => onChange(null)}>
                Clear
              </Button>
            )}
            <Button variant="ghost" size="sm" onClick={() => setChanging(true)}>
              Change
            </Button>
          </span>
        </div>
      )}
      {error && <p className="text-[13px] text-danger">{error}</p>}
    </div>
  );
}
