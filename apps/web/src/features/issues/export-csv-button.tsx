'use client';

import { Download } from 'lucide-react';
import { useId, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { useIssueFilterParam } from '@/features/filters/use-url-params';
import { useOrg } from '@/features/organizations/org-context';
import { ApiError } from '@/lib/api-client';
import { saveBlob } from '@/features/security/download';
import { issueExportHint, issueExportUrl } from './export-csv-url';

/**
 * Phase 12B-1, filter added in 12B-4. Downloads the issues the person may see as a CSV file: one
 * project, or the whole workspace, narrowed by the advanced filter in the page's URL (the same
 * `filter` parameter the issue list sends). The server decides what is in the file: the same
 * visibility and the same filter code as the list. The search box and the quick filters above the
 * list are screen state, not URL state, so they are not sent and the help text says so.
 */
export function ExportCsvButton({ projectId }: { projectId?: string }) {
  const { organization } = useOrg();
  const advancedFilter = useIssueFilterParam();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const hintId = useId();

  async function run() {
    setBusy(true);
    setError(null);
    try {
      let res: Response;
      try {
        res = await fetch(issueExportUrl(organization.id, { projectId, filter: advancedFilter.json }), {
          credentials: 'same-origin',
        });
      } catch {
        throw new ApiError(0, 'NETWORK', 'Can’t reach the server. Check your connection and try again.');
      }
      if (!res.ok) {
        const json = (await res.json().catch(() => null)) as { message?: string } | null;
        throw new ApiError(
          res.status,
          undefined,
          res.status === 429
            ? 'You have exported a lot in the last hour. Try again later.'
            : (json?.message ?? 'The export failed. Try again.'),
        );
      }
      const blob = await res.blob();
      const filename =
        /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ?? 'issues.csv';
      const rows = Number(res.headers.get('X-Export-Rows') ?? 0);
      const total = Number(res.headers.get('X-Export-Total') ?? 0);
      saveBlob(blob, filename);
      if (res.headers.get('X-Export-Truncated') === 'true') {
        toast.warning(
          `Only the first ${rows.toLocaleString()} of ${total.toLocaleString()} issues were exported.`,
        );
      } else toast.success(`Exported ${rows.toLocaleString()} ${rows === 1 ? 'issue' : 'issues'}`);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'The export failed. Try again.';
      setError(message);
      toast.error(message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <Button variant="secondary" onClick={run} loading={busy} aria-describedby={hintId}>
        <Download className="size-4" aria-hidden /> Export CSV
      </Button>
      <p id={hintId} className="text-xs text-subtle">
        {issueExportHint({ projectId, filtered: advancedFilter.json !== undefined })}
      </p>
      {error && (
        <p role="alert" className="text-xs font-medium text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
