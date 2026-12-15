'use client';

import * as React from 'react';
import { ArrowDown, ArrowUp, ChevronsUpDown } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Skeleton } from './skeleton';
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from './table';

const hideBelow = {
  sm: 'max-sm:hidden',
  md: 'max-md:hidden',
  lg: 'max-lg:hidden',
} as const;

export type Column<T> = {
  key: string;
  header: React.ReactNode;
  cell: (row: T) => React.ReactNode;
  /** Server-side sort key. Leave out for columns that cannot be sorted. */
  sortKey?: string;
  /** Hide this column on narrower screens so the table stays readable. */
  hideBelow?: keyof typeof hideBelow;
  align?: 'right';
  className?: string;
};

export type SortState = { key: string; order: 'asc' | 'desc' };

export function DataTable<T>({
  caption,
  columns,
  rows,
  getRowId,
  loading,
  skeletonRows = 6,
  empty,
  sort,
  onSortChange,
}: {
  /** Describes the table to screen readers. */
  caption: string;
  columns: Column<T>[];
  rows: T[];
  getRowId: (row: T) => string;
  loading?: boolean;
  skeletonRows?: number;
  empty?: React.ReactNode;
  sort?: SortState;
  onSortChange?: (sort: SortState) => void;
}) {
  const showEmpty = !loading && rows.length === 0;
  return (
    <div>
      <Table>
        <TableCaption>{caption}</TableCaption>
        <TableHeader>
          <TableRow className="text-[11px] font-semibold text-subtle hover:bg-transparent">
            {columns.map((col) => {
              const active = sort?.key === col.sortKey;
              return (
                <TableHead
                  key={col.key}
                  aria-sort={
                    col.sortKey && active
                      ? sort!.order === 'asc'
                        ? 'ascending'
                        : 'descending'
                      : undefined
                  }
                  className={cn(
                    col.hideBelow && hideBelow[col.hideBelow],
                    col.align === 'right' && 'text-right',
                    col.className,
                  )}
                >
                  {col.sortKey && onSortChange ? (
                    <button
                      type="button"
                      onClick={() =>
                        onSortChange({
                          key: col.sortKey!,
                          order: active && sort!.order === 'asc' ? 'desc' : 'asc',
                        })
                      }
                      className="-mx-1 inline-flex items-center gap-1 rounded-button px-1 py-0.5 hover:text-foreground"
                    >
                      {col.header}
                      {active ? (
                        sort!.order === 'asc' ? (
                          <ArrowUp className="size-3.5" aria-hidden />
                        ) : (
                          <ArrowDown className="size-3.5" aria-hidden />
                        )
                      ) : (
                        <ChevronsUpDown className="size-3.5 opacity-60" aria-hidden />
                      )}
                    </button>
                  ) : (
                    col.header
                  )}
                </TableHead>
              );
            })}
          </TableRow>
        </TableHeader>
        <TableBody>
          {loading &&
            Array.from({ length: skeletonRows }, (_, i) => (
              <TableRow key={i} className="hover:bg-transparent">
                {columns.map((col) => (
                  <TableCell
                    key={col.key}
                    className={cn(col.hideBelow && hideBelow[col.hideBelow])}
                  >
                    <Skeleton className="h-4 w-3/4" />
                  </TableCell>
                ))}
              </TableRow>
            ))}
          {!loading &&
            rows.map((row) => (
              <TableRow key={getRowId(row)}>
                {columns.map((col) => (
                  <TableCell
                    key={col.key}
                    className={cn(
                      col.hideBelow && hideBelow[col.hideBelow],
                      col.align === 'right' && 'text-right',
                      col.className,
                    )}
                  >
                    {col.cell(row)}
                  </TableCell>
                ))}
              </TableRow>
            ))}
        </TableBody>
      </Table>
      {showEmpty && empty}
    </div>
  );
}
