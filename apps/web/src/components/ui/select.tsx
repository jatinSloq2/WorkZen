import * as React from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';
import { inputClasses } from './input';

/** A native select: accessible and keyboard-friendly everywhere, styled to match inputs. */
export const Select = React.forwardRef<
  HTMLSelectElement,
  React.SelectHTMLAttributes<HTMLSelectElement> & { wrapperClassName?: string }
>(({ className, wrapperClassName, children, ...props }, ref) => (
  <div className={cn('relative', wrapperClassName)}>
    <select ref={ref} className={cn(inputClasses, 'appearance-none pr-9', className)} {...props}>
      {children}
    </select>
    <ChevronDown
      aria-hidden
      className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-subtle"
    />
  </div>
));
Select.displayName = 'Select';
