import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

export const fieldClasses =
  'min-h-12 w-full rounded-(--radius-control) border-2 border-(--line) bg-(--background) px-3 text-(--foreground) disabled:opacity-60 aria-[invalid=true]:border-red-500';

/** shadcn/ui Input, using the site's own colour variables. */
export function Input({ className, type = 'text', ...props }: ComponentProps<'input'>) {
  return <input type={type} className={cn(fieldClasses, className)} {...props} />;
}
