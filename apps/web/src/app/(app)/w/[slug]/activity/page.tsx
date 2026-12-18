'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  ACTIVITY_ACTIONS,
  ACTIVITY_RESOURCE_TYPES,
  AUDIT_EXPORT_MAX_ROWS,
  type ActivityDto,
  type ActivityResourceType,
} from '@work/shared';
import { Download, Lock, ScrollText } from 'lucide-react';
import { useState } from 'react';
import { PageContainer, PageHeader } from '@/components/layout/page';
import { EmptyState } from '@/components/layout/states';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { DataTable, type Column } from '@/components/ui/data-table';
import { Pagination } from '@/components/ui/pagination';
import { Alert } from '@/components/ui/alert';
import { DatePicker } from '@/components/ui/date-picker';
import { SelectField } from '@/components/ui/select';
import { toast } from 'sonner';
import { activityApi } from '@/features/activity/api';
import { describeActivity } from '@/features/activity/describe';
import { RetentionCard } from '@/features/activity/retention-card';
import { membersApi } from '@/features/members/api';
import { saveBlob } from '@/features/security/download';
import { useOrg } from '@/features/organizations/org-context';
import { formatDateTime } from '@/lib/format';

const PAGE_SIZE = 25;

export default function ActivityPage() {
  const { organization, can } = useOrg();
  const allowed = can('audit.read');
  const [page, setPage] = useState(1);
  const [action, setAction] = useState('');
  const [actorId, setActorId] = useState('');
  const [resourceType, setResourceType] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [exporting, setExporting] = useState(false);
  const canExport = can('audit.export');

  const filters = {
    from: from || undefined,
    to: to || undefined,
    actorId: actorId || undefined,
    action: action || undefined,
    // The select only offers values from ACTIVITY_RESOURCE_TYPES, so the narrowing is safe.
    resourceType: (resourceType || undefined) as ActivityResourceType | undefined,
  };
  const rangeInvalid = Boolean(from && to && from > to);
  const hasFilters = Object.values(filters).some(Boolean);
  const changeFilter = (set: (v: string) => void) => (v: string) => {
    set(v);
    setPage(1);
  };

  const people = useQuery({
    queryKey: ['activity-actors', organization.id],
    queryFn: () => membersApi.list(organization.id, { pageSize: 100 }),
    enabled: allowed,
    staleTime: 5 * 60_000,
  });

  const activity = useQuery({
    queryKey: ['activity', organization.id, page, filters],
    queryFn: () => activityApi.list(organization.id, { page, ...filters }),
    enabled: allowed && !rangeInvalid,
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

  async function exportCsv() {
    setExporting(true);
    try {
      const result = await activityApi.exportCsv(organization.id, filters);
      saveBlob(result.blob, result.filename);
      if (result.truncated) {
        toast.warning(
          `Only the newest ${result.rows.toLocaleString()} of ${result.total.toLocaleString()} entries were exported. Narrow the dates to get the rest.`,
        );
      } else toast.success(`Exported ${result.rows.toLocaleString()} entries`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'The export failed. Try again.');
    } finally {
      setExporting(false);
    }
  }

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
        <div className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3">
          <div className="space-y-1.5">
            <span className="text-[13px] font-semibold">From</span>
            <DatePicker value={from} onChange={changeFilter(setFrom)} clearable placeholder="Any day" invalid={rangeInvalid} />
          </div>
          <div className="space-y-1.5">
            <span className="text-[13px] font-semibold">To</span>
            <DatePicker value={to} onChange={changeFilter(setTo)} clearable placeholder="Any day" invalid={rangeInvalid} />
          </div>
          <div className="space-y-1.5">
            <span className="text-[13px] font-semibold">Person</span>
            <SelectField
              aria-label="Filter by person"
              value={actorId}
              onValueChange={changeFilter(setActorId)}
              options={[
                { value: '', label: 'Anyone' },
                ...(people.data?.items ?? []).map((m) => ({ value: m.userId, label: m.name })),
              ]}
            />
          </div>
          <div className="space-y-1.5">
            <span className="text-[13px] font-semibold">Action</span>
            <SelectField
              aria-label="Filter by action"
              value={action}
              onValueChange={changeFilter(setAction)}
              options={[
                { value: '', label: 'All actions' },
                ...Object.entries(ACTIVITY_ACTIONS).map(([key, label]) => ({ value: key, label })),
              ]}
            />
          </div>
          <div className="space-y-1.5">
            <span className="text-[13px] font-semibold">Type</span>
            <SelectField
              aria-label="Filter by type"
              value={resourceType}
              onValueChange={changeFilter(setResourceType)}
              options={[
                { value: '', label: 'Everything' },
                ...ACTIVITY_RESOURCE_TYPES.map((t) => ({
                  value: t,
                  label: t.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()),
                })),
              ]}
            />
          </div>
          <div className="flex items-end gap-2">
            {hasFilters && (
              <Button
                variant="ghost"
                onClick={() => {
                  setFrom('');
                  setTo('');
                  setActorId('');
                  setAction('');
                  setResourceType('');
                  setPage(1);
                }}
              >
                Clear filters
              </Button>
            )}
            {canExport && (
              <Button variant="secondary" onClick={exportCsv} loading={exporting} disabled={rangeInvalid}>
                <Download className="size-4" aria-hidden /> Export CSV
              </Button>
            )}
          </div>
        </div>
        {rangeInvalid && (
          <div className="px-4 pb-4">
            <Alert variant="error">The first day must not be after the last day.</Alert>
          </div>
        )}
        {canExport && activity.data && activity.data.total > AUDIT_EXPORT_MAX_ROWS && (
          <div className="px-4 pb-4">
            <Alert variant="warning">
              {activity.data.total.toLocaleString()} entries match. An export includes only the
              newest {AUDIT_EXPORT_MAX_ROWS.toLocaleString()}. Narrow the dates to export the rest.
            </Alert>
          </div>
        )}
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
            loading={activity.isPending && !rangeInvalid}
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
      {can('audit.retention') && <RetentionCard orgId={organization.id} />}
    </PageContainer>
  );
}
