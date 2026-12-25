'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  DATA_EXPORT_KEEP_DAYS,
  DATA_EXPORT_MAX_PER_DAY,
  DATA_EXPORT_STATUS_LABELS,
  EXPORT_LEFT_OUT,
  type DataExportDto,
  type DataExportStatus,
} from '@work/shared';
import { Download, FileArchive, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { PageContainer, PageHeader } from '@/components/layout/page';
import { EmptyState } from '@/components/layout/states';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { DataTable, type Column } from '@/components/ui/data-table';
import { ConfirmationDialog } from '@/components/ui/dialog';
import { useOrg } from '@/features/organizations/org-context';
import { formatDateTime } from '@/lib/format';
import { dataExportApi, dataExportsKey } from './api';

const TONE: Record<DataExportStatus, 'neutral' | 'warning' | 'success' | 'danger'> = {
  queued: 'neutral',
  running: 'warning',
  done: 'success',
  failed: 'danger',
  expired: 'neutral',
};

const sizeOf = (bytes: number | null) => {
  if (bytes === null) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

const messageOf = (err: unknown) =>
  err instanceof Error ? err.message : 'Something went wrong. Try again.';

/**
 * Owner only. Asking for an export starts a background job; this list refreshes every few seconds
 * while one is waiting or running. A finished export is downloaded through a link made when the
 * button is pressed (valid 24 hours), and the file is deleted after 7 days.
 */
export function DataExportScreen() {
  const { organization, can } = useOrg();
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const allowed = can('data.export');

  const list = useQuery({
    queryKey: dataExportsKey(organization.id),
    queryFn: () => dataExportApi.list(organization.id),
    enabled: allowed,
    // Poll only while something is being prepared.
    refetchInterval: (query) =>
      query.state.data?.exports.some((e) => e.status === 'queued' || e.status === 'running')
        ? 5_000
        : false,
  });
  const refresh = () =>
    void queryClient.invalidateQueries({ queryKey: dataExportsKey(organization.id) });

  const download = useMutation({
    mutationFn: (id: string) => dataExportApi.downloadLink(organization.id, id),
    onSuccess: (link) => {
      // The link itself sets the file name and forces a download.
      window.location.assign(link.url);
      refresh();
    },
    onError: (err) => {
      toast.error(messageOf(err));
      refresh();
    },
  });

  if (!allowed) {
    return (
      <PageContainer>
        <PageHeader title="Data export" />
        <Card>
          <EmptyState
            icon={FileArchive}
            title="Only the owner can export workspace data"
            description="Ask the owner of this workspace if you need a copy of its data."
          />
        </Card>
      </PageContainer>
    );
  }

  const data = list.data;
  const blocked =
    data?.blockedReason === 'in_progress'
      ? 'An export is being prepared. You can ask for another when it is done.'
      : data?.blockedReason === 'daily_limit'
        ? `You can ask for ${DATA_EXPORT_MAX_PER_DAY} exports in 24 hours.${
            data.nextRequestAt
              ? ` You can ask again after ${formatDateTime(data.nextRequestAt, organization.timezone)}.`
              : ''
          }`
        : null;

  const columns: Column<DataExportDto>[] = [
    {
      key: 'requested',
      header: 'Requested',
      cell: (e) => (
        <div>
          <div className="tabular-nums">{formatDateTime(e.createdAt, organization.timezone)}</div>
          <div className="text-[12px] text-muted-foreground">
            {e.requestedBy ? `by ${e.requestedBy.name}` : 'by a former owner'}
          </div>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (e) => (
        <div className="space-y-1">
          <Badge tone={TONE[e.status]}>{DATA_EXPORT_STATUS_LABELS[e.status]}</Badge>
          {e.error && <p className="max-w-xs text-[12px] text-muted-foreground">{e.error}</p>}
        </div>
      ),
    },
    {
      key: 'size',
      header: 'Size',
      hideBelow: 'sm',
      cell: (e) => <span className="tabular-nums">{sizeOf(e.sizeBytes)}</span>,
    },
    {
      key: 'expires',
      header: 'Download until',
      hideBelow: 'md',
      cell: (e) =>
        e.expiresAt && e.status === 'done' ? (
          <span className="tabular-nums">{formatDateTime(e.expiresAt, organization.timezone)}</span>
        ) : e.status === 'expired' ? (
          'Deleted'
        ) : (
          ''
        ),
    },
    {
      key: 'actions',
      header: <span className="sr-only">Actions</span>,
      align: 'right',
      cell: (e) =>
        e.canDownload ? (
          <Button
            size="sm"
            variant="secondary"
            onClick={() => download.mutate(e.id)}
            disabled={download.isPending && download.variables === e.id}
            aria-label={`Download the export requested ${formatDateTime(e.createdAt, organization.timezone)}`}
          >
            <Download className="size-4" aria-hidden /> Download
          </Button>
        ) : null,
    },
  ];

  return (
    <PageContainer>
      <PageHeader
        title="Data export"
        description="Take everything out: one ZIP of CSV and JSON files, built in the background."
        actions={
          <Button
            onClick={() => setConfirming(true)}
            disabled={!data || !data.canRequest}
            aria-describedby={blocked ? 'data-export-blocked' : undefined}
          >
            <FileArchive className="size-4" aria-hidden /> Request an export
          </Button>
        }
      />

      {blocked && (
        <Alert variant="info" className="mb-4" id="data-export-blocked">
          {blocked}
        </Alert>
      )}

      <Card className="mb-4">
        <CardHeader>
          <CardTitle>What you get</CardTitle>
          <CardDescription>
            Projects, members, teams, issues with custom fields, comments as plain text, labels,
            milestones, time off, work logs, holidays, review decisions and blockers. A README in
            the ZIP lists every file and column.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-[13px]">
          <p>
            <span className="font-semibold">Private projects are included</span>, because you can
            see every project. Each request is recorded in the activity log.
          </p>
          <div>
            <p className="font-semibold">Never included</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-5 text-muted-foreground">
              {EXPORT_LEFT_OUT.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
          <p className="text-muted-foreground">
            A finished export can be downloaded for {DATA_EXPORT_KEEP_DAYS} days, then the file is
            deleted. Each download link works for 24 hours.
          </p>
        </CardContent>
      </Card>

      {list.isError && (
        <Alert variant="error" className="mb-4">
          Could not load your exports.{' '}
          <Button variant="link"
            className="h-auto p-0 align-baseline text-[length:inherit] underline" onClick={() => void list.refetch()}>
            Try again
          </Button>
        </Alert>
      )}

      {!list.isError && (
        <Card>
          <div className="flex items-center justify-between border-b border-border px-4 py-3">
            <h2 className="font-semibold">Recent exports</h2>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => void list.refetch()}
              aria-label="Refresh the list"
            >
              <RefreshCw className="size-4" aria-hidden />
            </Button>
          </div>
          <DataTable
            caption="Recent data exports, newest first"
            columns={columns}
            rows={data?.exports ?? []}
            getRowId={(e) => e.id}
            loading={list.isPending}
            skeletonRows={3}
            empty={
              <EmptyState
                icon={FileArchive}
                title="No exports yet"
                description="Request one and it appears here while it is built. Large workspaces can take a few minutes."
              />
            }
          />
        </Card>
      )}

      <ConfirmationDialog
        open={confirming}
        onOpenChange={setConfirming}
        destructive={false}
        title="Request a data export?"
        description={
          <>
            This builds a ZIP with all of this workspace’s data, including private projects, and
            records the request in the activity log. You can ask for {DATA_EXPORT_MAX_PER_DAY}{' '}
            exports in 24 hours. Uploaded files are not included.
          </>
        }
        confirmLabel="Request export"
        onConfirm={async () => {
          await dataExportApi.request(organization.id);
          toast.success('Export requested. It is being prepared.');
          refresh();
        }}
      />
    </PageContainer>
  );
}
