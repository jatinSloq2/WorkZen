'use client';

import * as React from 'react';
import * as ScrollAreaPrimitive from '@radix-ui/react-scroll-area';
import { cn } from '@/lib/utils';

/**
 * shadcn/ui ScrollArea with Workhuddle's scrollbar: a slim track, a strong-outlined thumb and the
 * lime accent while it is dragged. Use it for panels that scroll inside the page (lists, menus,
 * sidebars, wide tables). The page itself and plain overflow areas get the same look from globals.css.
 */
export function ScrollArea({
  className,
  viewportClassName,
  children,
  orientation = 'vertical',
  ...props
}: React.ComponentProps<typeof ScrollAreaPrimitive.Root> & {
  /** Classes for the scrolling element, e.g. a max-height. */
  viewportClassName?: string;
  /** Which scrollbar to render. Use "both" for content that overflows both ways. */
  orientation?: 'vertical' | 'horizontal' | 'both';
}) {
  return (
    <ScrollAreaPrimitive.Root className={cn('relative overflow-hidden', className)} {...props}>
      <ScrollAreaPrimitive.Viewport
        className={cn('size-full rounded-[inherit] [&>div]:!block', viewportClassName)}
      >
        {children}
      </ScrollAreaPrimitive.Viewport>
      {(orientation === 'vertical' || orientation === 'both') && (
        <ScrollBar orientation="vertical" />
      )}
      {(orientation === 'horizontal' || orientation === 'both') && (
        <ScrollBar orientation="horizontal" />
      )}
      <ScrollAreaPrimitive.Corner className="bg-transparent" />
    </ScrollAreaPrimitive.Root>
  );
}

export function ScrollBar({
  className,
  orientation = 'vertical',
  ...props
}: React.ComponentProps<typeof ScrollAreaPrimitive.ScrollAreaScrollbar>) {
  return (
    <ScrollAreaPrimitive.ScrollAreaScrollbar
      orientation={orientation}
      className={cn(
        'flex touch-none select-none p-[2px] transition-colors duration-[120ms]',
        orientation === 'vertical' && 'h-full w-3 border-l border-l-transparent',
        orientation === 'horizontal' && 'h-3 flex-col border-t border-t-transparent',
        className,
      )}
      {...props}
    >
      <ScrollAreaPrimitive.ScrollAreaThumb
        className={cn(
          'relative flex-1 rounded-full border border-border-strong bg-border',
          'transition-colors duration-[120ms] hover:bg-border-strong data-[state=visible]:bg-border-strong',
          'active:border-primary active:bg-primary',
        )}
      />
    </ScrollAreaPrimitive.ScrollAreaScrollbar>
  );
}
