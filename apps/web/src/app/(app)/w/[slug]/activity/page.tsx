'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ACTIVITY_ACTIONS, type ActivityDto } from '@work/shared';
import { Lock, ScrollText } from 'lucide-react';
import { useState } from 'react';
import { PageContainer, PageHeader } from '@/components/layout/page';
import { EmptyState } from '@/components/layout/states';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { DataTable, type Column } from '@/components/ui/data-table';
import { Pagination } from '@/components/ui/pagination';
import { Select } from '@/components/ui/select';
import { activityApi } from '@/features/activity/api';
import { describeActivity } from '@/features/activity/describe';
import { useOrg } from '@/features/organizations/org-context';
import { formatDateTime } from '@/lib/format';

const PAGE_SIZE = 25;

export default function ActivityPage() {
  const { organization, can } = useOrg();
  const allowed = can('audit.read');
  const [page, setPage] = useState(1);
  const [action, setAction] = useState('');

  const activity = useQuery({
    queryKey: ['activity', organization.id, page, action],
    queryFn: () => activityApi.list(organization.id, { page, action: action || undefined }),
    enabled: allowed,
    placeholderData: keepPreviousData,
  });

  const columns: Column<ActivityDto>[] = [
    {
      key: 'when',
      header: 'When',
      cell: (a) => (
        <time
          dateTime={a.createdAt}
          className="whitespace-nowrap tabular-nums text-muted-foreground"
        >
          {formatDateTime(a.createdAt, organization.timezone)}
        </time>
      ),
    },
    {
      key: 'what',
      header: 'What happened',
      cell: (a) => (
        <div className="flex items-center gap-2.5">
          <Avatar name={a.actor?.name ?? '?'} size="sm" />
          <p>
            <span className="font-semibold">{a.actor?.name ?? 'Former member'}</span>{' '}
            {describeActivity(a)}
          </p>
        </div>
      ),
    },
  ];

  if (!allowed) {
    return (
      <PageContainer>
        <PageHeader title="Activity log" />
        <Card>
          <EmptyState
            icon={Lock}
            title="Only owners and admins can read the activity log"
            description="Ask an admin if you need to know what changed."
          />
        </Card>
      </PageContainer>
    );
  }

  return (
    <PageContainer>
      <PageHeader
        title="Activity log"
        description={`Who changed what in ${organization.name}. Times are in ${organization.timezone.replace(/_/g, ' ')}.`}
      />
      <Card>
        <div className="p-4">
          <Select
            aria-label="Filter by action"
            value={action}
            onChange={(e) => {
              setAction(e.target.value);
              setPage(1);
            }}
            wrapperClassName="w-full sm:w-64"
          >
            <option value="">All actions</option>
            {Object.entries(ACTIVITY_ACTIONS).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </Select>
        </div>
        {activity.isError ? (
          <EmptyState
            title="We couldn’t load the activity"
            action={<Button onClick={() => activity.refetch()}>Try again</Button>}
          />
        ) : (
          <DataTable
            caption="Workspace activity"
            columns={columns}
            rows={activity.data?.items ?? []}
            getRowId={(a) => a.id}
            loading={activity.isPending}
            empty={<EmptyState icon={ScrollText} title="Nothing here yet" />}
          />
        )}
        {activity.data && (
          <Pagination
            page={page}
            pageSize={PAGE_SIZE}
            total={activity.data.total}
            onPageChange={setPage}
          />
        )}
      </Card>
    </PageContainer>
  );
}
