import * as React from 'react';
import { cn } from '@/lib/utils';

export const inputClasses =
  'h-10 w-full rounded-input border border-border bg-surface px-3 text-sm text-foreground placeholder:text-subtle transition-colors duration-[120ms] hover:border-border-strong focus-visible:border-ring focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-0 disabled:cursor-not-allowed disabled:opacity-60 aria-[invalid=true]:border-danger max-md:h-11';

export const Input = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement>
>(({ className, type = 'text', ...props }, ref) => (
  <input ref={ref} type={type} className={cn(inputClasses, className)} {...props} />
));
Input.displayName = 'Input';
