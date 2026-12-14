import Link from 'next/link';
import { APP_NAME } from '@/lib/config';
import { cn } from '@/lib/utils';

/**
 * A W built from connected blocks: two outer posts, a centre post, two joiners.
 * Works in one colour (set `accent={false}`) and stays legible at 24px.
 */
export function LogoMark({ className, accent = true }: { className?: string; accent?: boolean }) {
  return (
    <svg
      viewBox="0 0 20 16"
      aria-hidden
      className={cn('h-[0.8em] w-[1em] shrink-0', className)}
      fill="currentColor"
    >
      <rect x="0" y="0" width="4" height="16" />
      <rect x="16" y="0" width="4" height="16" />
      <rect x="8" y="4" width="4" height="12" fill={accent ? 'var(--primary)' : 'currentColor'} />
      <rect x="4" y="12" width="4" height="4" />
      <rect x="12" y="12" width="4" height="4" />
    </svg>
  );
}

export function Logo({
  className,
  href = '/',
  collapsed = false,
}: {
  className?: string;
  href?: string;
  /** Show only the mark. The name stays available to screen readers. */
  collapsed?: boolean;
}) {
  return (
    <Link
      href={href}
      className={cn(
        'inline-flex items-center gap-2.5 rounded-button text-[1.125rem] font-extrabold tracking-tight text-foreground',
        className,
      )}
    >
      <LogoMark className="text-[1.5rem]" />
      <span className={cn(collapsed && 'sr-only')}>{APP_NAME}</span>
    </Link>
  );
}
