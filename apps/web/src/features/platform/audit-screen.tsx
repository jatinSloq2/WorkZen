'use client';

import { useQuery } from '@tanstack/react-query';
import { PLATFORM_PAGE_SIZE, type PlatformAuditEntryDto } from '@work/shared';
import * as React from 'react';
import { PageHeader } from '@/components/layout/page';
import { EmptyState } from '@/components/layout/states';
import { Pagination } from '@/components/ui/pagination';
import { formatDateTime } from '@/lib/format';
import { platformApi, platformKeys } from './api';
import { QueryBoundary } from './platform-shell';

/** Reasons are plain text: React escapes them and `whitespace-pre-wrap` only keeps line breaks. */
export function AuditTable({ items }: { items: PlatformAuditEntryDto[] }) {
  if (items.length === 0) return <EmptyState title="Nothing recorded yet" />;
  return (
    <div className="overflow-x-auto rounded-card border border-border bg-surface">
      <table className="w-full text-left text-[13px]">
        <caption className="sr-only">Platform audit entries</caption>
        <thead className="border-b border-border text-muted-foreground">
          <tr>
            <th scope="col" className="px-4 py-2">When</th>
            <th scope="col" className="px-4 py-2">Staff</th>
            <th scope="col" className="px-4 py-2">Action</th>
            <th scope="col" className="px-4 py-2">Organization</th>
            <th scope="col" className="px-4 py-2">Reason</th>
          </tr>
        </thead>
        <tbody>
          {items.map((entry) => (
            <tr key={entry.id} className="border-b border-divider align-top last:border-0">
              <td className="whitespace-nowrap px-4 py-2">{formatDateTime(entry.createdAt)}</td>
              <td className="px-4 py-2">{entry.staffEmail}</td>
              <td className="px-4 py-2 font-mono text-[12px]">{entry.action}</td>
              <td className="px-4 py-2">{entry.organizationName ?? entry.organizationId ?? 'none'}</td>
              <td className="max-w-md whitespace-pre-wrap break-words px-4 py-2">{entry.reason ?? ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function AuditScreen() {
  const [page, setPage] = React.useState(1);
  const query = useQuery({
    queryKey: platformKeys.audit({ page }),
    queryFn: () => platformApi.audit({ page }),
    placeholderData: (previous) => previous,
  });
  return (
    <>
      <PageHeader
        title="Audit"
        description="Every staff action on the platform, newest first. Entries cannot be edited or deleted."
      />
      <QueryBoundary query={query}>
        {query.data && (
          <div className="space-y-0">
            <AuditTable items={query.data.items} />
            <Pagination
              page={query.data.page}
              pageSize={query.data.pageSize || PLATFORM_PAGE_SIZE}
              total={query.data.total}
              onPageChange={setPage}
            />
          </div>
        )}
      </QueryBoundary>
    </>
  );
}
