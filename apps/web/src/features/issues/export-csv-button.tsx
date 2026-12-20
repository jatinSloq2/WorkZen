'use client';

import { Download } from 'lucide-react';
import { useId, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { useIssueFilterParam, useUrlParams } from '@/features/filters/use-url-params';
import { useOrg } from '@/features/organizations/org-context';
import { ApiError } from '@/lib/api-client';
import { saveBlob } from '@/features/security/download';
import { issueExportHint, issueExportUrl } from './export-csv-url';
import { isFiltered, issueQueryOf, readListFilters } from './list-url-state';

/**
 * Phase 12B-1, filter added in 12B-4, search and quick filters added in the gaps job. Downloads
 * the issues the person may see as a CSV file: one project, or the whole workspace, narrowed by
 * the same URL parameters the issue list reads (`filter`, `q`, `state`, `category`, ...). The list
 * and this button build their parameters from one function (`issueQueryOf`), so the file is the
 * list on screen. The server decides what is in the file: the same visibility and the same filter
 * code as the list.
 */
export function ExportCsvButton({ projectId }: { projectId?: string }) {
  const { organization } = useOrg();
  const advancedFilter = useIssueFilterParam();
  // The search, Open only and quick filters are in the URL, so the file is the list on screen.
  const { params } = useUrlParams();
  const filters = readListFilters(params);
  const scope = issueQueryOf(filters, { projectId }, advancedFilter.json);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const hintId = useId();

  async function run() {
    setBusy(true);
    setError(null);
    try {
      let res: Response;
      try {
        res = await fetch(issueExportUrl(organization.id, scope), {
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
        {issueExportHint({ projectId, filtered: isFiltered(filters, advancedFilter.json) })}
      </p>
      {error && (
        <p role="alert" className="text-xs font-medium text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
