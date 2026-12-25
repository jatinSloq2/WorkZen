'use client';

import * as CheckboxPrimitive from '@radix-ui/react-checkbox';
import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

/** shadcn/ui Checkbox, on Radix. */
export function Checkbox({ className, ...props }: ComponentProps<typeof CheckboxPrimitive.Root>) {
  return (
    <CheckboxPrimitive.Root
      className={cn(
        'grid size-4 shrink-0 place-items-center rounded-[4px] border border-(--border-strong) text-xs leading-none data-[state=checked]:border-(--primary) data-[state=checked]:bg-(--primary) data-[state=checked]:text-(--on-primary)',
        className,
      )}
      {...props}
    >
      <CheckboxPrimitive.Indicator aria-hidden>✓</CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  );
}
