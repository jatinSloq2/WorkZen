import { cn } from '@/lib/utils';

/** A plain progress bar. The number is shown beside it by the caller, so colour is never the only cue. */
export function Progress({
  value,
  max = 100,
  label,
  className,
}: {
  value: number;
  max?: number;
  label: string;
  className?: string;
}) {
  const pct = max <= 0 ? 0 : Math.min(100, Math.max(0, (value / max) * 100));
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={value}
      className={cn(
        'h-2.5 w-full overflow-hidden rounded-full border border-border-strong bg-hover',
        className,
      )}
    >
      <div
        className="h-full bg-primary transition-[width] duration-200"
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}
