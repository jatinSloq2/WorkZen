'use client';

import * as React from 'react';
import { Command } from 'cmdk';
import { Check, ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';
import { inputClasses } from './input';
import { Popover, PopoverContent, PopoverTrigger } from './popover';
import { ScrollArea } from './scroll-area';

export type ComboboxOption = { value: string; label: string };

/**
 * A select with a search box, for long lists such as time zones. It is the shadcn/ui Combobox
 * pattern: Popover + Command. Use SelectField instead when the list is short.
 */
export function Combobox({
  value,
  onValueChange,
  options,
  placeholder = 'Select…',
  searchPlaceholder = 'Search…',
  emptyText = 'Nothing matches.',
  id,
  disabled,
  invalid,
  className,
}: {
  value: string;
  onValueChange: (value: string) => void;
  options: ComboboxOption[];
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  id?: string;
  disabled?: boolean;
  invalid?: boolean;
  className?: string;
}) {
  const [open, setOpen] = React.useState(false);
  const current = options.find((o) => o.value === value);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          id={id}
          role="combobox"
          aria-expanded={open}
          disabled={disabled}
          aria-invalid={invalid ? true : undefined}
          className={cn(
            inputClasses,
            'flex items-center justify-between gap-2 text-left',
            !current && 'text-subtle',
            className,
          )}
        >
          <span className="truncate">{current?.label ?? placeholder}</span>
          <ChevronDown className="size-4 shrink-0 text-subtle" aria-hidden />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-[var(--radix-popover-trigger-width)] min-w-[16rem] p-0"
      >
        <Command
          // Match on the label, not on the value, so "New York" finds "America/New_York".
          filter={(itemValue, search) =>
            itemValue.toLowerCase().includes(search.trim().toLowerCase()) ? 1 : 0
          }
        >
          <Command.Input
            placeholder={searchPlaceholder}
            className="h-10 w-full border-b border-divider bg-transparent px-3 text-sm outline-none placeholder:text-subtle"
          />
          <ScrollArea viewportClassName="max-h-64">
            <Command.List className="p-1">
              <Command.Empty className="px-3 py-6 text-center text-[13px] text-muted-foreground">
                {emptyText}
              </Command.Empty>
              {options.map((o) => (
                <Command.Item
                  key={o.value}
                  value={`${o.label} ${o.value}`}
                  onSelect={() => {
                    onValueChange(o.value);
                    setOpen(false);
                  }}
                  className="flex min-h-9 cursor-pointer items-center justify-between gap-2 rounded-button px-2.5 py-1.5 text-[13px] data-[selected=true]:bg-hover"
                >
                  <span className="truncate">{o.label}</span>
                  {o.value === value && (
                    <Check className="size-4 shrink-0 text-primary" aria-hidden />
                  )}
                </Command.Item>
              ))}
            </Command.List>
          </ScrollArea>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
