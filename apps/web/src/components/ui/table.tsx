import * as React from 'react';
import { cn } from '@/lib/utils';
import { ScrollArea } from './scroll-area';

/** shadcn/ui Table primitives. The table scrolls sideways inside its own area on narrow screens. */
export function Table({ className, ...props }: React.HTMLAttributes<HTMLTableElement>) {
  return (
    <ScrollArea orientation="horizontal">
      <table
        className={cn('w-full min-w-[32rem] border-collapse text-left text-[13px]', className)}
        {...props}
      />
    </ScrollArea>
  );
}

export const TableCaption = ({
  className,
  ...props
}: React.HTMLAttributes<HTMLTableCaptionElement>) => (
  <caption className={cn('sr-only', className)} {...props} />
);

export const TableHeader = (props: React.HTMLAttributes<HTMLTableSectionElement>) => (
  <thead {...props} />
);
export const TableBody = (props: React.HTMLAttributes<HTMLTableSectionElement>) => (
  <tbody {...props} />
);

export function TableRow({ className, ...props }: React.HTMLAttributes<HTMLTableRowElement>) {
  return (
    <tr
      className={cn(
        'border-b border-divider transition-colors last:border-0 hover:bg-hover/60',
        className,
      )}
      {...props}
    />
  );
}

export function TableHead({ className, ...props }: React.ThHTMLAttributes<HTMLTableCellElement>) {
  return <th scope="col" className={cn('px-4 py-2.5 font-semibold', className)} {...props} />;
}

export function TableCell({ className, ...props }: React.TdHTMLAttributes<HTMLTableCellElement>) {
  return <td className={cn('px-4 py-3 align-middle', className)} {...props} />;
}
