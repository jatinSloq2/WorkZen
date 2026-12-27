'use client';

import { useQuery } from '@tanstack/react-query';
import { PLATFORM_PAGE_SIZE, type PlatformOrgStatus } from '@work/shared';
import Link from 'next/link';
import * as React from 'react';
import { PageHeader } from '@/components/layout/page';
import { EmptyState } from '@/components/layout/states';
import { Badge } from '@/components/ui/badge';
import { Pagination } from '@/components/ui/pagination';
import { SearchInput } from '@/components/ui/search-input';
import { formatDateTime } from '@/lib/format';
import { platformApi, platformKeys } from './api';
import { QueryBoundary } from './platform-shell';

export function useDebounced<T>(value: T, ms = 300): T {
  const [debounced, setDebounced] = React.useState(value);
  React.useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return debounced;
}

export function StatusBadge({ status }: { status: PlatformOrgStatus }) {
  return <Badge tone={status === 'suspended' ? 'danger' : 'success'}>{status}</Badge>;
}

export function OrganizationsScreen() {
  const [text, setText] = React.useState('');
  const [status, setStatus] = React.useState<'' | PlatformOrgStatus>('');
  const [page, setPage] = React.useState(1);
  const q = useDebounced(text.trim());
  React.useEffect(() => setPage(1), [q, status]);

  const params = { q: q || undefined, status: status || undefined, page };
  const query = useQuery({
    queryKey: platformKeys.orgs(params),
    queryFn: () => platformApi.orgs(params),
    placeholderData: (previous) => previous,
  });

  return (
    <>
      <PageHeader
        title="Organizations"
        description="Counts and status only. Customer content is never shown here."
      />
      <div className="flex flex-wrap items-center gap-3">
        <SearchInput
          label="Search organizations"
          placeholder="Name, slug or owner email"
          value={text}
          onChange={setText}
          className="w-full max-w-sm"
        />
        <label className="flex items-center gap-2 text-[13px]">
          Status
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value as '' | PlatformOrgStatus)}
            className="h-9 rounded-button border border-border bg-surface px-2"
          >
            <option value="">All</option>
            <option value="active">Active</option>
            <option value="suspended">Suspended</option>
          </select>
        </label>
      </div>
      <QueryBoundary query={query}>
        {query.data && query.data.items.length === 0 ? (
          <EmptyState title="No organizations match" description="Try a different search or status." />
        ) : (
          query.data && (
            <div className="overflow-x-auto rounded-card border border-border bg-surface">
              <table className="w-full text-left text-[13px]">
                <caption className="sr-only">Organizations</caption>
                <thead className="border-b border-border text-muted-foreground">
                  <tr>
                    <th scope="col" className="px-4 py-2">Organization</th>
                    <th scope="col" className="px-4 py-2">Owner</th>
                    <th scope="col" className="px-4 py-2 text-right">Members</th>
                    <th scope="col" className="px-4 py-2 text-right">Projects</th>
                    <th scope="col" className="px-4 py-2 text-right">Issues</th>
                    <th scope="col" className="px-4 py-2">Last activity</th>
                    <th scope="col" className="px-4 py-2">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {query.data.items.map((org) => (
                    <tr key={org.id} className="border-b border-divider last:border-0">
                      <td className="px-4 py-2">
                        <Link
                          href={`/platform/organizations/${org.id}`}
                          className="font-semibold text-link hover:underline"
                        >
                          {org.name}
                        </Link>
                        <div className="text-muted-foreground">{org.slug}</div>
                      </td>
                      <td className="px-4 py-2">{org.owner ? org.owner.email : 'none'}</td>
                      <td className="px-4 py-2 text-right tabular-nums">{org.memberCount}</td>
                      <td className="px-4 py-2 text-right tabular-nums">{org.projectCount}</td>
                      <td className="px-4 py-2 text-right tabular-nums">{org.issueCount}</td>
                      <td className="px-4 py-2">
                        {org.lastActivityAt ? formatDateTime(org.lastActivityAt) : 'none'}
                      </td>
                      <td className="px-4 py-2">
                        <StatusBadge status={org.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <Pagination
                page={query.data.page}
                pageSize={query.data.pageSize || PLATFORM_PAGE_SIZE}
                total={query.data.total}
                onPageChange={setPage}
              />
            </div>
          )
        )}
      </QueryBoundary>
      <p className="text-[12px] text-muted-foreground">
        Last activity is the later of the newest sign-in session of any member and the newest entry in
        the organization&apos;s own audit log.
      </p>
    </>
  );
}
