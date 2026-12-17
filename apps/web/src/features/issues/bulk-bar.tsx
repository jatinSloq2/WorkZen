'use client';

import { useMutation, useQuery } from '@tanstack/react-query';
import {
  BULK_ACTIONS,
  BULK_ACTION_LABELS,
  ISSUE_PRIORITIES,
  ISSUE_PRIORITY_LABELS,
  type BulkAction,
  type BulkIssuesInput,
  type BulkResultDto,
} from '@work/shared';
import { useState } from 'react';
import { toast } from 'sonner';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DatePicker } from '@/components/ui/date-picker';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { SelectField } from '@/components/ui/select';
import { useOrg } from '@/features/organizations/org-context';
import { projectsApi } from '@/features/projects/api';
import { MemberPicker } from '@/features/teams/member-picker';
import { BulkAssignCapacityHint } from '@/features/workload/bulk-assign-hint';
import { ApiError } from '@/lib/api-client';
import { issuesApi } from './api';
import { useIssueCache, useIssueMeta } from './hooks';
import { mergeBulkResults, needingReason } from './reason';
import { useReasonPrompt } from './reason-dialog';

/**
 * Appears above the list while issues are ticked. One action for all of them; the server checks
 * each issue by itself, so a result dialog lists what was done, refused or failed.
 */
export function BulkBar({ ids, onClear }: { ids: string[]; onClear: () => void }) {
  const { organization } = useOrg();
  const cache = useIssueCache(organization.id);
  const meta = useIssueMeta(organization.id);
  const [action, setAction] = useState<BulkAction | ''>('');
  const [statusId, setStatusId] = useState('');
  const [priority, setPriority] = useState('');
  const [labelMode, setLabelMode] = useState<'add' | 'remove' | 'set'>('add');
  const [labelId, setLabelId] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [projectId, setProjectId] = useState('');
  const [assignee, setAssignee] = useState<{ id: string; name: string } | null>(null);
  const [choosingAssignee, setChoosingAssignee] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [result, setResult] = useState<BulkResultDto>();
  const reasonPrompt = useReasonPrompt();

  const projects = useQuery({
    queryKey: ['projects', organization.id, 'for-bulk-move'],
    queryFn: () => projectsApi.list(organization.id, { pageSize: 100, sort: 'name' }),
    enabled: action === 'move',
  });

  function body(): BulkIssuesInput | null {
    switch (action) {
      case 'status':
        return statusId ? { action, issueIds: ids, statusId } : null;
      case 'assignee':
        return { action, issueIds: ids, assigneeId: assignee?.id ?? null };
      case 'priority':
        return priority
          ? { action, issueIds: ids, priority: priority as (typeof ISSUE_PRIORITIES)[number] }
          : null;
      case 'labels':
        return labelId ? { action, issueIds: ids, mode: labelMode, labelIds: [labelId] } : null;
      case 'due_date':
        return { action, issueIds: ids, dueDate: dueDate || null };
      case 'move':
        return projectId ? { action, issueIds: ids, projectId } : null;
      case 'delete':
        return { action, issueIds: ids };
      default:
        return null;
    }
  }
  const payload = body();

  const run = useMutation({
    mutationFn: async (b: BulkIssuesInput) => {
      const first = await issuesApi.bulk(organization.id, b);
      if (b.action !== 'status') return first;
      // Issues that are moving back were refused only for want of a reason: ask once for all of
      // them, then run those again. Cancelling leaves them refused, and the result says so.
      const needReason = needingReason(first);
      if (needReason.length === 0) return first;
      const reason = await reasonPrompt.ask({
        message: 'These issues are moving back.',
        count: needReason.length,
      });
      if (reason === null) return first;
      const second = await issuesApi.bulk(organization.id, { ...b, issueIds: needReason, reason });
      return mergeBulkResults(first, second);
    },
    onSuccess: (r) => {
      setResult(r);
      setConfirming(false);
      cache.refresh();
      void cache.invalidateMeta();
    },
    onError: (err) => {
      setConfirming(false);
      toast.error(err instanceof ApiError ? err.message : 'The bulk change could not run');
    },
  });

  const actions = BULK_ACTIONS;

  return (
    <>
      {reasonPrompt.dialog}
      <div
        role="region"
        aria-label="Bulk actions"
        className="flex flex-wrap items-center gap-3 rounded-input border-2 border-border-strong bg-surface p-3"
      >
        <span className="text-[13px] font-semibold tabular-nums">{ids.length} selected</span>
        <SelectField
          aria-label="Bulk action"
          value={action}
          onValueChange={(v) => setAction(v as BulkAction)}
          placeholder="Choose an action"
          className="w-full sm:w-48"
          options={actions.map((a) => ({ value: a, label: BULK_ACTION_LABELS[a] }))}
        />
        {action === 'status' && (
          <SelectField
            aria-label="New status"
            value={statusId}
            onValueChange={setStatusId}
            placeholder="Status"
            className="w-full sm:w-44"
            options={(meta.data?.statuses ?? []).map((s) => ({ value: s.id, label: s.name }))}
          />
        )}
        {action === 'priority' && (
          <SelectField
            aria-label="New priority"
            value={priority}
            onValueChange={setPriority}
            placeholder="Priority"
            className="w-full sm:w-40"
            options={ISSUE_PRIORITIES.map((p) => ({ value: p, label: ISSUE_PRIORITY_LABELS[p] }))}
          />
        )}
        {action === 'labels' && (
          <>
            <SelectField
              aria-label="Label change"
              value={labelMode}
              onValueChange={(v) => setLabelMode(v as typeof labelMode)}
              className="w-full sm:w-36"
              options={[
                { value: 'add', label: 'Add label' },
                { value: 'remove', label: 'Remove label' },
                { value: 'set', label: 'Set only' },
              ]}
            />
            <SelectField
              aria-label="Label"
              value={labelId}
              onValueChange={setLabelId}
              placeholder="Label"
              className="w-full sm:w-40"
              options={(meta.data?.labels ?? []).map((l) => ({ value: l.id, label: l.name }))}
            />
          </>
        )}
        {action === 'due_date' && (
          <DatePicker clearable value={dueDate} onChange={setDueDate} className="w-full sm:w-48" />
        )}
        {action === 'move' && (
          <SelectField
            aria-label="Target project"
            value={projectId}
            onValueChange={setProjectId}
            placeholder="Project"
            className="w-full sm:w-52"
            options={(projects.data?.items ?? [])
              .filter((p) => !p.archivedAt)
              .map((p) => ({ value: p.id, label: `${p.key} · ${p.name}` }))}
          />
        )}
        {action === 'assignee' && (
          <span className="flex items-center gap-2 text-[13px]">
            {choosingAssignee ? (
              <MemberPicker
                label="Search for assignee"
                value={assignee?.id ?? null}
                onChange={(m) => {
                  setAssignee({ id: m.id, name: m.name });
                  setChoosingAssignee(false);
                }}
              />
            ) : (
              <>
                <span className={assignee ? 'font-semibold' : 'text-muted-foreground'}>
                  {assignee?.name ?? 'Unassigned'}
                </span>
                <Button variant="ghost" size="sm" onClick={() => setChoosingAssignee(true)}>
                  Choose person
                </Button>
                {assignee && (
                  <Button variant="ghost" size="sm" onClick={() => setAssignee(null)}>
                    Unassign
                  </Button>
                )}
              </>
            )}
          </span>
        )}
        {action === 'assignee' && assignee && (
          <BulkAssignCapacityHint assignee={assignee} issueIds={ids} />
        )}
        <span className="ml-auto flex gap-2">
          <Button
            variant={action === 'delete' ? 'destructive' : 'primary'}
            size="sm"
            disabled={!payload}
            loading={run.isPending}
            onClick={() =>
              action === 'delete' ? setConfirming(true) : payload && run.mutate(payload)
            }
          >
            Apply
          </Button>
          <Button variant="ghost" size="sm" onClick={onClear}>
            Clear
          </Button>
        </span>
      </div>

      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Move {ids.length} issues to the trash?</DialogTitle>
            <DialogDescription>
              Each issue (and everything under it) can be restored from the Trash for 30 days.
              Issues you may not delete are skipped and reported.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setConfirming(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              loading={run.isPending}
              onClick={() => payload && run.mutate(payload)}
            >
              Move to trash
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(result)}
        onOpenChange={(open) => {
          if (!open) {
            setResult(undefined);
            if (result && result.summary.refused + result.summary.failed === 0) onClear();
          }
        }}
      >
        <DialogContent className="max-h-[85vh] max-w-xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {result ? BULK_ACTION_LABELS[result.action] : 'Result'}: {result?.summary.done} done
            </DialogTitle>
            <DialogDescription>
              {result?.summary.refused ?? 0} refused, {result?.summary.failed ?? 0} failed.
            </DialogDescription>
          </DialogHeader>
          {result && result.summary.refused + result.summary.failed === 0 ? (
            <Alert variant="success">Every issue was changed.</Alert>
          ) : (
            <ul className="space-y-1.5 text-[13px]">
              {result?.results.map((r) => (
                <li key={r.issueId} className="flex flex-wrap items-center gap-2">
                  <Badge
                    tone={
                      r.outcome === 'done'
                        ? 'success'
                        : r.outcome === 'refused'
                          ? 'warning'
                          : 'danger'
                    }
                  >
                    {r.outcome}
                  </Badge>
                  <span className="font-mono font-semibold">{r.key ?? 'Unknown issue'}</span>
                  {r.message && <span className="text-muted-foreground">{r.message}</span>}
                </li>
              ))}
            </ul>
          )}
          <DialogFooter>
            <Button onClick={() => setResult(undefined)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
