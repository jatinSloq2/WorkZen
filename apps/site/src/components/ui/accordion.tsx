'use client';

import * as AccordionPrimitive from '@radix-ui/react-accordion';
import type { ComponentProps, ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** shadcn/ui Accordion, on Radix. */
export const Accordion = AccordionPrimitive.Root;
export const AccordionItem = AccordionPrimitive.Item;

export function AccordionTrigger({
  className,
  children,
  mark,
  ...props
}: ComponentProps<typeof AccordionPrimitive.Trigger> & { mark?: ReactNode }) {
  return (
    <AccordionPrimitive.Header>
      <AccordionPrimitive.Trigger
        className={cn(
          'group flex w-full cursor-pointer items-center justify-between gap-6 text-left',
          className,
        )}
        {...props}
      >
        {children}
        {mark ?? (
          <span aria-hidden className="faq-mark shrink-0 group-data-[state=open]:rotate-45">
            +
          </span>
        )}
      </AccordionPrimitive.Trigger>
    </AccordionPrimitive.Header>
  );
}

/** Stays in the page while closed, so the answers are in the server HTML for search engines. */
export function AccordionContent({
  className,
  children,
  ...props
}: ComponentProps<typeof AccordionPrimitive.Content>) {
  return (
    <AccordionPrimitive.Content forceMount className="data-[state=closed]:hidden" {...props}>
      <div className={cn('rise', className)}>{children}</div>
    </AccordionPrimitive.Content>
  );
}
