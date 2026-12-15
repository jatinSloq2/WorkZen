import * as React from 'react';
import { cn } from '@/lib/utils';
import { inputClasses } from './input';

export const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.TextareaHTMLAttributes<HTMLTextAreaElement>
>(({ className, rows = 3, ...props }, ref) => (
  <textarea
    ref={ref}
    rows={rows}
    className={cn(inputClasses, 'h-auto min-h-20 resize-y py-2 leading-relaxed', className)}
    {...props}
  />
));
Textarea.displayName = 'Textarea';
