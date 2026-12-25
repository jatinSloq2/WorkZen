'use client';

import * as React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { DayPicker } from 'react-day-picker';
import { cn } from '@/lib/utils';
import { SelectField } from './select';

/** shadcn/ui Calendar (react-day-picker v9) in the Workhuddle style. */
export function Calendar({
  className,
  classNames,
  showOutsideDays = true,
  captionLayout = 'dropdown',
  ...props
}: React.ComponentProps<typeof DayPicker>) {
  const year = new Date().getFullYear();
  return (
    <DayPicker
      showOutsideDays={showOutsideDays}
      captionLayout={captionLayout}
      weekStartsOn={1}
      startMonth={new Date(year - 50, 0)}
      endMonth={new Date(year + 10, 11)}
      className={cn('p-1', className)}
      classNames={{
        root: 'w-fit',
        months: 'relative flex flex-col gap-4',
        month: 'space-y-3',
        month_caption: 'flex h-9 items-center justify-center px-9',
        caption_label: 'text-sm font-semibold',
        dropdowns: 'flex items-center justify-center gap-1',
        nav: 'pointer-events-none absolute inset-x-0 top-0 flex h-9 items-center justify-between',
        button_previous:
          'pointer-events-auto grid size-9 place-items-center rounded-button text-muted-foreground hover:bg-hover hover:text-foreground disabled:opacity-40',
        button_next:
          'pointer-events-auto grid size-9 place-items-center rounded-button text-muted-foreground hover:bg-hover hover:text-foreground disabled:opacity-40',
        month_grid: 'w-full border-collapse',
        weekdays: 'flex',
        weekday: 'w-9 text-center text-[11px] font-semibold text-subtle',
        week: 'mt-1 flex w-full',
        day: 'size-9 p-0 text-center text-[13px]',
        day_button:
          'grid size-9 place-items-center rounded-button tabular-nums transition-colors hover:bg-hover focus-visible:outline-2 focus-visible:outline-ring',
        today: 'font-bold text-primary [&>button]:border [&>button]:border-border-strong',
        selected:
          '[&>button]:bg-primary [&>button]:font-bold [&>button]:text-primary-foreground [&>button]:hover:bg-primary',
        outside: 'text-subtle opacity-60',
        disabled: 'opacity-40',
        hidden: 'invisible',
        ...classNames,
      }}
      components={{
        // Month and year pickers use the shadcn Select instead of the library's native <select>.
        Dropdown: ({ value, options, onChange, 'aria-label': label }) => (
          <SelectField
            aria-label={label}
            value={String(value)}
            onValueChange={(v) =>
              onChange?.({ target: { value: v } } as React.ChangeEvent<HTMLSelectElement>)
            }
            options={(options ?? []).map((o) => ({
              value: String(o.value),
              label: o.label,
              disabled: o.disabled,
            }))}
            triggerClassName="h-8 gap-1 px-2 text-[13px] font-semibold max-md:h-9"
          />
        ),
        Chevron: ({ orientation, className: c }) =>
          orientation === 'left' ? (
            <ChevronLeft className={cn('size-4', c)} aria-hidden />
          ) : (
            <ChevronRight className={cn('size-4', c)} aria-hidden />
          ),
      }}
      {...props}
    />
  );
}
