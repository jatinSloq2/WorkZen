'use client';

import { LABEL_COLORS, type LabelDto } from '@work/shared';
import { Command } from 'cmdk';
import { Check, Plus, Tag } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { ScrollArea } from '@/components/ui/scroll-area';
import { useOrg } from '@/features/organizations/org-context';
import { ApiError } from '@/lib/api-client';
import { labelsApi } from './api';
import { useIssueCache, useIssueMeta } from './hooks';
import { LabelChip } from './badges';

/** Pick labels from a searchable list. People who may manage labels can also create one inline. */
export function LabelsPicker({
  value,
  onChange,
  disabled,
}: {
  value: string[];
  onChange: (ids: string[]) => void;
  disabled?: boolean;
}) {
  const { organization, can } = useOrg();
  const meta = useIssueMeta(organization.id);
  const cache = useIssueCache(organization.id);
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const labels: LabelDto[] = meta.data?.labels ?? [];
  const typed = search.trim();
  const exists = labels.some((l) => l.name.toLowerCase() === typed.toLowerCase());

  const toggle = (id: string) =>
    onChange(value.includes(id) ? value.filter((v) => v !== id) : [...value, id]);

  async function createLabel() {
    try {
      const color = LABEL_COLORS[labels.length % LABEL_COLORS.length]!;
      const label = await labelsApi.create(organization.id, { name: typed, color });
      await cache.invalidateMeta();
      onChange([...value, label.id]);
      setSearch('');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not create the label');
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-1.5">
        {value.map((id) => {
          const l = labels.find((x) => x.id === id);
          return l ? <LabelChip key={id} label={l} /> : null;
        })}
        {value.length === 0 && <span className="text-[13px] text-muted-foreground">No labels</span>}
      </div>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button variant="secondary" size="sm" disabled={disabled}>
            <Tag className="size-4" aria-hidden /> Labels
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-64 p-0">
          <Command filter={(v, s) => (v.toLowerCase().includes(s.trim().toLowerCase()) ? 1 : 0)}>
            <Command.Input
              value={search}
              onValueChange={setSearch}
              placeholder="Search or create…"
              className="h-10 w-full border-b border-divider bg-transparent px-3 text-sm outline-none placeholder:text-subtle"
            />
            <ScrollArea viewportClassName="max-h-60">
              <Command.List className="p-1">
                <Command.Empty className="px-3 py-4 text-center text-[13px] text-muted-foreground">
                  No labels match.
                </Command.Empty>
                {labels.map((l) => (
                  <Command.Item
                    key={l.id}
                    value={l.name}
                    onSelect={() => toggle(l.id)}
                    className="flex min-h-9 cursor-pointer items-center justify-between gap-2 rounded-button px-2.5 py-1.5 text-[13px] data-[selected=true]:bg-hover"
                  >
                    <LabelChip label={l} />
                    {value.includes(l.id) && (
                      <Check className="size-4 text-primary" aria-label="Selected" />
                    )}
                  </Command.Item>
                ))}
              </Command.List>
            </ScrollArea>
            {can('labels.manage') && typed && !exists && (
              <button
                type="button"
                onClick={createLabel}
                className="flex w-full items-center gap-2 border-t border-divider px-3 py-2.5 text-left text-[13px] font-semibold hover:bg-hover"
              >
                <Plus className="size-4" aria-hidden /> Create “{typed}”
              </button>
            )}
          </Command>
        </PopoverContent>
      </Popover>
    </div>
  );
}
