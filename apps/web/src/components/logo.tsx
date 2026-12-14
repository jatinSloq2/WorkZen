import Link from 'next/link';
import { APP_NAME } from '@/lib/config';
import { cn } from '@/lib/utils';

export function Logo({ className }: { className?: string }) {
  return (
    <Link
      href="/"
      className={cn('inline-flex items-center gap-2.5 font-semibold tracking-tight', className)}
    >
      <span aria-hidden className="h-5 w-1 rounded-full bg-primary" />
      {APP_NAME}
    </Link>
  );
}
