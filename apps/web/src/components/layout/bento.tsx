import * as React from 'react';
import { cn } from '@/lib/utils';

/** Columns out of 12. Below the xl breakpoint the grid halves, then stacks. */
const spans = {
  3: 'md:col-span-3 xl:col-span-3',
  4: 'md:col-span-3 xl:col-span-4',
  6: 'md:col-span-3 xl:col-span-6',
  8: 'md:col-span-6 xl:col-span-8',
  12: 'md:col-span-6 xl:col-span-12',
} as const;

export function BentoGrid({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn('grid grid-cols-1 gap-4 md:grid-cols-6 xl:grid-cols-12', className)}
      {...props}
    />
  );
}

export function BentoCard({
  span = 4,
  variant = 'default',
  title,
  description,
  action,
  className,
  bodyClassName,
  children,
}: {
  span?: keyof typeof spans;
  /** `neo` is for the one or two cards that deserve emphasis on a screen. */
  variant?: 'default' | 'neo';
  title?: React.ReactNode;
  description?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
  bodyClassName?: string;
  children?: React.ReactNode;
}) {
  return (
    <section
      className={cn(
        'flex min-w-0 flex-col rounded-card bg-surface',
        variant === 'neo' ? 'border-2 border-border-strong shadow-neo' : 'border border-border',
        spans[span],
        className,
      )}
    >
      {(title || action) && (
        <header className="flex items-start justify-between gap-3 px-5 pt-5">
          <div className="min-w-0 space-y-0.5">
            {title && <h2 className="text-base font-semibold">{title}</h2>}
            {description && <p className="text-[13px] text-muted-foreground">{description}</p>}
          </div>
          {action}
        </header>
      )}
      <div className={cn('flex-1 p-5', title && 'pt-4', bodyClassName)}>{children}</div>
    </section>
  );
}

/** A large number with a plain label. Numbers use tabular figures so they do not jitter. */
export function Stat({
  value,
  label,
  hint,
}: {
  value: React.ReactNode;
  label: string;
  hint?: React.ReactNode;
}) {
  return (
    <div className="space-y-1">
      <p className="text-[2.25rem] font-bold leading-none tracking-tight tabular-nums">{value}</p>
      <p className="text-[13px] font-semibold">{label}</p>
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}
