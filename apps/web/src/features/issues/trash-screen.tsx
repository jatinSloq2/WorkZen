'use client';

import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';
import type { TrashedIssueDto } from '@work/shared';
import { TRASH_RETENTION_DAYS } from '@work/shared';
import { Trash2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { PageContainer, PageHeader } from '@/components/layout/page';
import { EmptyState } from '@/components/layout/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { DataTable, type Column } from '@/components/ui/data-table';
import { Pagination } from '@/components/ui/pagination';
import { useOrg } from '@/features/organizations/org-context';
import { ApiError } from '@/lib/api-client';
import { formatDateTime } from '@/lib/format';
import { issuesApi } from './api';
import { TypeIcon } from './badges';
import { useIssueCache } from './hooks';

const PAGE_SIZE = 20;

/** Deleted issues, for 30 days. People who may restore see the ones they may restore. */
export function TrashScreen() {
  const { organization, can } = useOrg();
  const allowed = can('issues.restore');
  const cache = useIssueCache(organization.id);
  const [page, setPage] = useState(1);

  const trash = useQuery({
    queryKey: ['issues', organization.id, 'trash', page],
    queryFn: () => issuesApi.trash(organization.id, { page, pageSize: PAGE_SIZE }),
    enabled: allowed,
    placeholderData: keepPreviousData,
  });
  const restore = useMutation({
    mutationFn: (id: string) => issuesApi.restore(organization.id, id),
    onSuccess: (issue) => {
      cache.set(issue);
      toast.success(`${issue.key} restored`);
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not restore it'),
  });

  if (!allowed) {
    return (
      <PageContainer>
        <EmptyState
          icon={Trash2}
          title="You cannot open the trash"
          description="Ask an admin or a project manager to restore an issue for you."
        />
      </PageContainer>
    );
  }

  const columns: Column<TrashedIssueDto>[] = [
    {
      key: 'issue',
      header: 'Issue',
      cell: (i) => (
        <div className="flex min-w-0 items-start gap-2.5">
          <TypeIcon type={i.type} className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <div className="min-w-0">
            <p className="truncate font-semibold">{i.title}</p>
            <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
              <span className="font-mono font-semibold">{i.key}</span>
              <span>· {i.project.name}</span>
              {i.childCount > 0 && <span>· and {i.childCount} more below it</span>}
            </p>
          </div>
        </div>
      ),
    },
    {
      key: 'deleted',
      header: 'Deleted',
      hideBelow: 'md',
      cell: (i) => (
        <span className="text-[13px]">
          {formatDateTime(i.deletedAt, organization.timezone)}
          {i.deletedBy && <span className="text-muted-foreground"> by {i.deletedBy.name}</span>}
        </span>
      ),
    },
    {
      key: 'left',
      header: 'Removed for good',
      hideBelow: 'sm',
      cell: (i) => (
        <Badge tone={i.daysLeft <= 3 ? 'danger' : 'neutral'}>
          {i.daysLeft} {i.daysLeft === 1 ? 'day' : 'days'}
        </Badge>
      ),
    },
    {
      key: 'actions',
      header: '',
      cell: (i) => (
        <span className="flex justify-end">
          <Button
            variant="secondary"
            size="sm"
            disabled={!i.canRestore}
            loading={restore.isPending && restore.variables === i.id}
            title={i.canRestore ? undefined : 'Its project is archived'}
            onClick={() => restore.mutate(i.id)}
          >
            Restore
          </Button>
        </span>
      ),
    },
  ];

  return (
    <PageContainer>
      <PageHeader
        title="Trash"
        description={`Deleted issues stay here for ${TRASH_RETENTION_DAYS} days, then are removed for good. Restoring brings back the number, comments and links.`}
      />
      <Card>
        <DataTable
          caption="Deleted issues"
          columns={columns}
          rows={trash.data?.items ?? []}
          getRowId={(i) => i.id}
          loading={trash.isPending}
          empty={
            <EmptyState
              icon={Trash2}
              title="The trash is empty"
              description="Issues you delete will wait here before they are removed."
            />
          }
        />
      </Card>
      {trash.data && (
        <Pagination
          page={page}
          pageSize={PAGE_SIZE}
          total={trash.data.total}
          onPageChange={setPage}
        />
      )}
    </PageContainer>
  );
}
