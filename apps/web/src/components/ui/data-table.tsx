'use client';

import * as React from 'react';
import { ArrowDown, ArrowUp, ChevronsUpDown } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Skeleton } from './skeleton';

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
    <div className="overflow-x-auto">
      <table className="w-full min-w-[32rem] border-collapse text-left text-[13px]">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-divider text-[11px] font-semibold text-subtle">
            {columns.map((col) => {
              const active = sort?.key === col.sortKey;
              return (
                <th
                  key={col.key}
                  scope="col"
                  aria-sort={
                    col.sortKey && active
                      ? sort!.order === 'asc'
                        ? 'ascending'
                        : 'descending'
                      : undefined
                  }
                  className={cn(
                    'px-4 py-2.5 font-semibold',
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
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {loading &&
            Array.from({ length: skeletonRows }, (_, i) => (
              <tr key={i} className="border-b border-divider last:border-0">
                {columns.map((col) => (
                  <td
                    key={col.key}
                    className={cn('px-4 py-3', col.hideBelow && hideBelow[col.hideBelow])}
                  >
                    <Skeleton className="h-4 w-3/4" />
                  </td>
                ))}
              </tr>
            ))}
          {!loading &&
            rows.map((row) => (
              <tr
                key={getRowId(row)}
                className="border-b border-divider transition-colors last:border-0 hover:bg-hover/60"
              >
                {columns.map((col) => (
                  <td
                    key={col.key}
                    className={cn(
                      'px-4 py-3 align-middle',
                      col.hideBelow && hideBelow[col.hideBelow],
                      col.align === 'right' && 'text-right',
                      col.className,
                    )}
                  >
                    {col.cell(row)}
                  </td>
                ))}
              </tr>
            ))}
        </tbody>
      </table>
      {showEmpty && empty}
    </div>
  );
}
