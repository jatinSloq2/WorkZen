'use client';

import * as React from 'react';
import { CalendarDays, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { formatDateOnly } from '@/lib/format';
import { Calendar } from './calendar';
import { inputClasses } from './input';
import { Popover, PopoverContent, PopoverTrigger } from './popover';

const pad = (n: number) => String(n).padStart(2, '0');
/** "2026-12-14" to a Date at local midnight, so the same day shows everywhere. */
const parse = (v: string) => {
  const [y, m, d] = v.split('-').map(Number);
  return y && m && d ? new Date(y, m - 1, d) : undefined;
};
const format = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/**
 * A date field that opens a calendar. The value is a plain "YYYY-MM-DD" string, which is what the
 * API takes, with no time zone attached.
 */
export function DatePicker({
  value,
  onChange,
  id,
  placeholder = 'Pick a date',
  disabled,
  invalid,
  clearable,
  className,
  'aria-describedby': describedBy,
}: {
  value: string;
  onChange: (value: string) => void;
  id?: string;
  placeholder?: string;
  disabled?: boolean;
  invalid?: boolean;
  /** Shows a button that clears the date, for optional dates. */
  clearable?: boolean;
  className?: string;
  'aria-describedby'?: string;
}) {
  const [open, setOpen] = React.useState(false);
  const selected = value ? parse(value) : undefined;
  return (
    <div className="relative">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            id={id}
            disabled={disabled}
            aria-invalid={invalid ? true : undefined}
            aria-describedby={describedBy}
            className={cn(
              inputClasses,
              'flex items-center justify-between gap-2 text-left',
              !selected && 'text-subtle',
              clearable && selected && 'pr-14',
              className,
            )}
          >
            <span className="truncate tabular-nums">
              {selected ? formatDateOnly(value) : placeholder}
            </span>
            <CalendarDays className="size-4 shrink-0 text-subtle" aria-hidden />
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-auto p-3">
          <Calendar
            mode="single"
            selected={selected}
            defaultMonth={selected}
            onSelect={(d) => {
              if (d) {
                onChange(format(d));
                setOpen(false);
              }
            }}
          />
        </PopoverContent>
      </Popover>
      {clearable && selected && !disabled && (
        <button
          type="button"
          aria-label="Clear date"
          onClick={() => onChange('')}
          className="absolute right-9 top-1/2 grid size-6 -translate-y-1/2 place-items-center rounded-button text-subtle hover:bg-hover hover:text-foreground"
        >
          <X className="size-3.5" aria-hidden />
        </button>
      )}
    </div>
  );
}
