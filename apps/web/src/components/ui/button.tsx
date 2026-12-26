import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * DESIGN.md section 14. Primary and secondary carry the hard shadow and move on hover and press.
 * Every state exists: hover, active, focus (global ring), disabled and loading.
 */
export const buttonVariants = cva(
  [
    'inline-flex select-none items-center justify-center gap-2 whitespace-nowrap font-semibold',
    'transition-[transform,box-shadow,background-color,color] duration-[120ms] ease-out',
    'disabled:pointer-events-none disabled:opacity-50 aria-busy:pointer-events-none',
  ],
  {
    variants: {
      variant: {
        primary:
          'rounded-button border-2 border-border-strong bg-primary text-primary-foreground shadow-[3px_3px_0_var(--shadow-color)] hover:-translate-x-px hover:-translate-y-px hover:shadow-[4px_4px_0_var(--shadow-color)] active:translate-x-0.5 active:translate-y-0.5 active:shadow-[1px_1px_0_var(--shadow-color)] disabled:shadow-none',
        secondary:
          'rounded-button border-2 border-border-strong bg-surface text-foreground shadow-[3px_3px_0_var(--shadow-color)] hover:-translate-x-px hover:-translate-y-px hover:bg-hover hover:shadow-[4px_4px_0_var(--shadow-color)] active:translate-x-0.5 active:translate-y-0.5 active:shadow-[1px_1px_0_var(--shadow-color)] disabled:shadow-none',
        ghost: 'rounded-button text-foreground hover:bg-hover active:bg-hover/70',
        link: 'rounded-button text-link underline-offset-4 hover:underline',
        destructive:
          'rounded-button border-2 border-danger bg-danger text-background shadow-[3px_3px_0_var(--shadow-color)] hover:-translate-x-px hover:-translate-y-px hover:shadow-[4px_4px_0_var(--shadow-color)] active:translate-x-0.5 active:translate-y-0.5 active:shadow-[1px_1px_0_var(--shadow-color)] disabled:shadow-none',
        'destructive-ghost': 'rounded-button text-danger hover:bg-danger/10 active:bg-danger/15',
      },
      size: {
        sm: 'h-8 px-3 text-[13px]',
        md: 'h-10 px-4 text-[13px] max-md:h-11',
        lg: 'h-11 px-5 text-sm',
        icon: 'size-10 max-md:size-11',
        'icon-sm': 'size-8',
      },
    },
    defaultVariants: { variant: 'primary', size: 'md' },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
  loading?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    { className, variant, size, asChild, loading, children, disabled, type, onClick, ...props },
    ref,
  ) => {
    // A handler that returns a promise keeps the button busy until it settles.
    const [pending, setPending] = React.useState(false);
    const running = React.useRef(false);
    const working = loading || pending;
    const handleClick = (event: React.MouseEvent<HTMLButtonElement>) => {
      if (running.current) return;
      const result = onClick?.(event) as unknown;
      if (!(result instanceof Promise)) return;
      running.current = true;
      setPending(true);
      const done = () => {
        running.current = false;
        setPending(false);
      };
      void result.then(done, done);
    };
    const classes = cn(buttonVariants({ variant, size }), className);
    if (asChild) {
      return (
        <Slot ref={ref} className={classes} onClick={onClick} {...props}>
          {children}
        </Slot>
      );
    }
    return (
      <button
        ref={ref}
        type={type ?? 'button'}
        className={classes}
        disabled={disabled || working}
        aria-busy={working || undefined}
        onClick={onClick && handleClick}
        {...props}
      >
        {working && <Loader2 className="size-4 animate-spin" aria-hidden />}
        {children}
      </button>
    );
  },
);
Button.displayName = 'Button';
