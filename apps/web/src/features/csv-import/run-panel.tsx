'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { IMPORT_ACTIVE_RUN_STATUSES, type ImportJobDto } from '@work/shared';
import { Download } from 'lucide-react';
import { useId, useState } from 'react';
import { toast } from 'sonner';
import { LoadingState } from '@/components/layout/states';
import { Checkbox } from '@/components/ui/checkbox';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { useOrg } from '@/features/organizations/org-context';
import { ApiError } from '@/lib/api-client';
import { csvImportRunApi } from './run-api';

/** Phase 12B-2b. The confirm step and the progress and result view of a CSV import. */

const messageOf = (err: unknown) =>
  err instanceof ApiError ? err.message : 'Something went wrong. Try again.';

const ENDED: Record<string, string> = {
  completed: 'The import finished',
  completed_with_errors: 'The import finished, and some rows need a look',
  failed: 'The import stopped because of a problem',
  canceled: 'The import was canceled',
};

/** Shown under the check results when the file can be imported. */
export function ConfirmStep({
  job,
  projectId,
  onStarted,
}: {
  job: ImportJobDto;
  projectId: string;
  onStarted: (job: ImportJobDto) => void;
}) {
  const { organization } = useOrg();
  const checkId = useId();
  const [understood, setUnderstood] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const preview = job.preview;
  const ready = job.status === 'previewed' && !!preview && preview.canImport;

  const start = useMutation({
    mutationFn: () => csvImportRunApi.confirm(organization.id, projectId, job.id),
    onSuccess: (next) => {
      toast.success('The import started');
      onStarted(next);
    },
    onError: (err) => setError(messageOf(err)),
  });

  if (!ready) {
    return (
      <div className="space-y-1 rounded-card border border-dashed border-border p-4">
        <Button disabled aria-describedby={`${checkId}-why`}>Import</Button>
        <p id={`${checkId}-why`} className="text-xs text-subtle">
          {preview && !preview.canImport
            ? 'Fix the errors the check found, then check the file again.'
            : 'Check the file first. You can import when the check finds no errors.'}
        </p>
      </div>
    );
  }
  return (
    <section aria-labelledby={`${checkId}-h`} className="space-y-3 rounded-card border border-border p-4">
      <h2 id={`${checkId}-h`} className="text-sm font-semibold">Ready to import</h2>
      <ul className="list-disc space-y-1 pl-5 text-sm">
        <li>{preview.totalRows - preview.emptyRows} rows will be created as issues in this project.</li>
        {preview.rowsWithWarnings > 0 && (
          <li>{preview.rowsWithWarnings} rows have warnings. They are still imported; see the check results.</li>
        )}
        <li>A row that fails when it is saved is skipped and listed in a report. The others go on.</li>
        <li>Rows are checked again as they are imported, because the workspace may have changed.</li>
      </ul>
      <Alert variant="warning">
        <p>An import cannot be undone as a whole. You can cancel it while it runs, but issues already created stay.</p>
      </Alert>
      <label className="flex items-start gap-2 text-sm">
        <Checkbox
                    className="mt-0.5"
          checked={understood}
          onCheckedChange={(v) => setUnderstood(v === true)}
        />
        <span>I understand that the issues created cannot be removed together.</span>
      </label>
      {error && <Alert variant="error"><p role="alert">{error}</p></Alert>}
      <Button onClick={() => start.mutate()} loading={start.isPending} disabled={!understood}>
        Import {preview.totalRows - preview.emptyRows} rows
      </Button>
    </section>
  );
}

/** Progress while the job runs (polls every 2 seconds), then the result, the warnings and the report. */
export function RunPanel({
  job: initial,
  projectId,
  onChange,
}: {
  job: ImportJobDto;
  projectId: string;
  onChange: (job: ImportJobDto) => void;
}) {
  const { organization } = useOrg();
  const queryClient = useQueryClient();
  const active = IMPORT_ACTIVE_RUN_STATUSES.includes(initial.status);
  const key = ['csv-import', organization.id, projectId, initial.id, 'progress'] as const;
  const poll = useQuery({
    queryKey: key,
    queryFn: async () => {
      const next = await csvImportRunApi.progress(organization.id, projectId, initial.id);
      onChange(next);
      return next;
    },
    initialData: initial,
    refetchInterval: (q) => (q.state.data && IMPORT_ACTIVE_RUN_STATUSES.includes(q.state.data.status) ? 2000 : false),
    enabled: active,
  });
  const job = poll.data ?? initial;
  const run = job.run;

  const cancel = useMutation({
    mutationFn: () => csvImportRunApi.cancel(organization.id, projectId, job.id),
    onSuccess: (next) => {
      onChange(next);
      void queryClient.invalidateQueries({ queryKey: key });
    },
    onError: (err) => toast.error(messageOf(err)),
  });
  const download = useMutation({
    mutationFn: () => csvImportRunApi.report(organization.id, projectId, job.id),
    onSuccess: (link) => window.location.assign(link.url),
    onError: (err) => toast.error(messageOf(err)),
  });

  if (!run) return <LoadingState label="Loading the import" />;
  const running = IMPORT_ACTIVE_RUN_STATUSES.includes(run.status);
  const percent = run.totalRows > 0 ? Math.min(100, Math.round((run.processed / run.totalRows) * 100)) : 0;

  return (
    <section aria-live="polite" className="space-y-4">
      <h2 className="text-lg font-semibold">
        {running ? (run.status === 'queued' ? 'Waiting to start' : 'Importing…') : ENDED[run.status]}
      </h2>
      <div
        role="progressbar"
        aria-label="Import progress"
        aria-valuemin={0}
        aria-valuemax={run.totalRows}
        aria-valuenow={run.processed}
        className="h-2 w-full overflow-hidden rounded-full bg-muted"
      >
        <div className="h-full bg-primary transition-all" style={{ width: `${percent}%` }} />
      </div>
      <p className="text-sm text-subtle">
        {run.processed} of {run.totalRows} rows handled: {run.created} created, {run.skipped} skipped, {run.failed} failed
        {run.warned > 0 ? `, ${run.warned} with warnings` : ''}.
      </p>
      {run.cancelRequested && running && <p className="text-sm">Stopping after the current row…</p>}
      {run.failureReason && <Alert variant="error"><p>{run.failureReason}</p></Alert>}
      {poll.isError && <Alert variant="error"><p>{messageOf(poll.error)} Retrying…</p></Alert>}

      {running && !run.cancelRequested && (
        <Button variant="secondary" onClick={() => cancel.mutate()} loading={cancel.isPending}>
          Cancel import
        </Button>
      )}

      {run.recent.length > 0 ? (
        <div className="space-y-2">
          <h3 className="text-sm font-semibold">Rows that need a look</h3>
          <ul className="space-y-1 text-sm">
            {run.recent.map((r) => (
              <li key={r.row}>
                <span className="font-medium">Row {r.row}</span> ({r.state}): {r.message}
              </li>
            ))}
          </ul>
        </div>
      ) : (
        !running && <p className="text-sm text-subtle">No row needed attention.</p>
      )}

      {run.reportAvailable && (
        <Button variant="secondary" onClick={() => download.mutate()} loading={download.isPending}>
          <Download aria-hidden className="size-4" /> Download the report ({run.reportRows} rows)
        </Button>
      )}
      {run.expired && (
        <p className="text-sm text-subtle">The report and the uploaded file were removed 7 days after the import ended.</p>
      )}
    </section>
  );
}
