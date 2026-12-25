'use client';

import { useQuery } from '@tanstack/react-query';
import { PLATFORM_PAGE_SIZE, type PlatformOrgStatus } from '@work/shared';
import Link from 'next/link';
import * as React from 'react';
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { SelectField } from '@/components/ui/select';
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
        <div className="flex items-center gap-2 text-[13px]">
          <span aria-hidden>Status</span>
          <SelectField
            aria-label="Status"
            value={status}
            onValueChange={(v) => setStatus(v as '' | PlatformOrgStatus)}
            options={[
              { value: '', label: 'All' },
              { value: 'active', label: 'Active' },
              { value: 'suspended', label: 'Suspended' },
            ]}
            className="w-40"
          />
        </div>
      </div>
      <QueryBoundary query={query}>
        {query.data && query.data.items.length === 0 ? (
          <EmptyState title="No organizations match" description="Try a different search or status." />
        ) : (
          query.data && (
            <div className="overflow-hidden rounded-card border border-border bg-surface">
              <Table>
                <TableCaption className="sr-only">Organizations</TableCaption>
                <TableHeader className="border-b border-border text-muted-foreground">
                  <TableRow>
                    <TableHead scope="col" className="px-4 py-2">Organization</TableHead>
                    <TableHead scope="col" className="px-4 py-2">Owner</TableHead>
                    <TableHead scope="col" className="px-4 py-2 text-right">Members</TableHead>
                    <TableHead scope="col" className="px-4 py-2 text-right">Projects</TableHead>
                    <TableHead scope="col" className="px-4 py-2 text-right">Issues</TableHead>
                    <TableHead scope="col" className="px-4 py-2">Last activity</TableHead>
                    <TableHead scope="col" className="px-4 py-2">Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {query.data.items.map((org) => (
                    <TableRow key={org.id} className="border-b border-divider last:border-0">
                      <TableCell className="px-4 py-2">
                        <Link
                          href={`/platform/organizations/${org.id}`}
                          className="font-semibold text-link hover:underline"
                        >
                          {org.name}
                        </Link>
                        <div className="text-muted-foreground">{org.slug}</div>
                      </TableCell>
                      <TableCell className="px-4 py-2">{org.owner ? org.owner.email : 'none'}</TableCell>
                      <TableCell className="px-4 py-2 text-right tabular-nums">{org.memberCount}</TableCell>
                      <TableCell className="px-4 py-2 text-right tabular-nums">{org.projectCount}</TableCell>
                      <TableCell className="px-4 py-2 text-right tabular-nums">{org.issueCount}</TableCell>
                      <TableCell className="px-4 py-2">
                        {org.lastActivityAt ? formatDateTime(org.lastActivityAt) : 'none'}
                      </TableCell>
                      <TableCell className="px-4 py-2">
                        <StatusBadge status={org.status} />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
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
