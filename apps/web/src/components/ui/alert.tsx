import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { AlertCircle, CheckCircle2, Info, TriangleAlert } from 'lucide-react';
import { cn } from '@/lib/utils';

const alertVariants = cva('flex gap-3 rounded-card border p-3 text-[13px]', {
  variants: {
    variant: {
      info: 'border-info/50 bg-info/10 text-foreground [&>svg]:text-info',
      error: 'border-danger/50 bg-danger/10 text-foreground [&>svg]:text-danger',
      success: 'border-success/50 bg-success/10 text-foreground [&>svg]:text-success',
      warning: 'border-warning/50 bg-warning/10 text-foreground [&>svg]:text-warning',
    },
  },
  defaultVariants: { variant: 'info' },
});

const icons = { info: Info, error: AlertCircle, success: CheckCircle2, warning: TriangleAlert };

/** The icon carries the meaning too, so status never depends on colour alone. */
export function Alert({
  className,
  variant = 'info',
  children,
  ...props
}: React.HTMLAttributes<HTMLDivElement> & VariantProps<typeof alertVariants>) {
  const Icon = icons[variant ?? 'info'];
  return (
    <div
      role={variant === 'error' ? 'alert' : 'status'}
      className={cn(alertVariants({ variant }), className)}
      {...props}
    >
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
      <div className="min-w-0 space-y-2">{children}</div>
    </div>
  );
}
