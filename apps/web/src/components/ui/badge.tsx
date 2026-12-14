import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const badgeVariants = cva(
  'inline-flex items-center gap-1 rounded-button border px-2 py-0.5 text-[11px] font-semibold leading-4',
  {
    variants: {
      tone: {
        neutral: 'border-border bg-hover text-muted-foreground',
        primary: 'border-primary/60 bg-primary/15 text-link',
        accent: 'border-accent/60 bg-accent/15 text-foreground',
        success: 'border-success/50 bg-success/10 text-success',
        warning: 'border-warning/50 bg-warning/10 text-warning',
        danger: 'border-danger/50 bg-danger/10 text-danger',
        info: 'border-info/50 bg-info/10 text-info',
      },
    },
    defaultVariants: { tone: 'neutral' },
  },
);

export function Badge({
  className,
  tone,
  ...props
}: React.HTMLAttributes<HTMLSpanElement> & VariantProps<typeof badgeVariants>) {
  return <span className={cn(badgeVariants({ tone }), className)} {...props} />;
}
