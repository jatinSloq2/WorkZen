'use client';

import type { RecurringRuleDto, RecurringRunStatus } from '@work/shared';
import { useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { LoadingState } from '@/components/layout/states';
import { useOrg } from '@/features/organizations/org-context';
import { formatDate } from '@/lib/format';
import { useRecurringRuns } from './hooks';

export const RUN_STATUS_LABELS: Record<RecurringRunStatus, string> = {
  created: 'Created',
  skipped: 'Skipped',
  failed: 'Failed',
};

/** The history of one rule: every period with its result and, when there is one, the reason. */
export function RunsDialog({
  rule,
  onOpenChange,
}: {
  rule: RecurringRuleDto | null;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={rule !== null} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
        {rule && <RunsBody rule={rule} />}
      </DialogContent>
    </Dialog>
  );
}

function RunsBody({ rule }: { rule: RecurringRuleDto }) {
  const { organization } = useOrg();
  const [page, setPage] = useState(1);
  const runs = useRecurringRuns(organization.id, rule.id, page);
  const pages = runs.data ? Math.max(1, Math.ceil(runs.data.total / runs.data.pageSize)) : 1;
  return (
    <>
      <DialogHeader>
        <DialogTitle>Run history</DialogTitle>
        <DialogDescription>{rule.name}</DialogDescription>
      </DialogHeader>
      {runs.isPending && <LoadingState label="Loading runs" />}
      {runs.isError && (
        <Alert variant="error">
          Runs could not be loaded.{' '}
          <Button variant="ghost" size="sm" onClick={() => void runs.refetch()}>
            Try again
          </Button>
        </Alert>
      )}
      {runs.isSuccess && runs.data.items.length === 0 && (
        <p className="text-sm text-muted-foreground">Nothing has run yet.</p>
      )}
      {runs.isSuccess && runs.data.items.length > 0 && (
        <ul className="space-y-2" aria-label="Runs">
          {runs.data.items.map((r) => (
            <li key={r.id} className="rounded-card border border-border p-3 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{r.periodKey}</span>
                <Badge>{RUN_STATUS_LABELS[r.status]}</Badge>
                {r.trigger === 'manual' && <Badge>Run now</Badge>}
                {r.issueKey && <span className="font-mono text-[13px]">{r.issueKey}</span>}
                <span className="ml-auto text-[13px] text-muted-foreground">
                  {formatDate(r.startedAt, organization.timezone)}
                </span>
              </div>
              {r.reason && <p className="mt-1 text-[13px] text-muted-foreground">{r.reason}</p>}
            </li>
          ))}
        </ul>
      )}
      {runs.isSuccess && pages > 1 && (
        <div className="flex items-center justify-between pt-2 text-[13px]">
          <Button variant="ghost" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>
            Newer
          </Button>
          <span>
            Page {page} of {pages}
          </span>
          <Button variant="ghost" size="sm" disabled={page >= pages} onClick={() => setPage(page + 1)}>
            Older
          </Button>
        </div>
      )}
    </>
  );
}
