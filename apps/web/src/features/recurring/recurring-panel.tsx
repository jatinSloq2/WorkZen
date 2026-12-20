'use client';

import { useQueryClient } from '@tanstack/react-query';
import type { RecurringRuleDto } from '@work/shared';
import { CalendarClock, Plus } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { EmptyState, LoadingState } from '@/components/layout/states';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ConfirmationDialog } from '@/components/ui/dialog';
import { useOrg } from '@/features/organizations/org-context';
import { ApiError } from '@/lib/api-client';
import { formatDateTime } from '@/lib/format';
import { recurringApi } from './api';
import { recurringKey, useRecurringRules } from './hooks';
import { RecurringFormDialog } from './recurring-form-dialog';
import { RUN_STATUS_LABELS, RunsDialog } from './runs-dialog';

const STATUS_LABELS = { active: 'Active', paused: 'Paused', ended: 'Ended' } as const;

/**
 * Recurring tasks. With `projectId` it is the project's tab (and can add rules); without it, the
 * workspace list that a notification opens.
 */
export function RecurringPanel({ projectId, archived = false }: { projectId?: string; archived?: boolean }) {
  const { organization, can } = useOrg();
  const queryClient = useQueryClient();
  const allowed = can('recurring.manage');
  const list = useRecurringRules(organization.id, projectId, allowed);
  const [editing, setEditing] = useState<RecurringRuleDto | 'new' | null>(null);
  const [history, setHistory] = useState<RecurringRuleDto | null>(null);
  const [removing, setRemoving] = useState<RecurringRuleDto | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  if (!allowed) {
    return (
      <EmptyState
        title="Recurring tasks are managed by owners, admins and managers"
        description="Ask one of them to set one up."
      />
    );
  }

  async function act(rule: RecurringRuleDto, run: () => Promise<unknown>, done: string) {
    setBusy(rule.id);
    try {
      await run();
      await queryClient.invalidateQueries({ queryKey: recurringKey(organization.id) });
      toast.success(done);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Something went wrong. Try again.');
    } finally {
      setBusy(null);
    }
  }

  const rules = list.data ?? [];
  const add =
    projectId && !archived ? (
      <Button onClick={() => setEditing('new')}>
        <Plus className="size-4" aria-hidden /> New recurring task
      </Button>
    ) : undefined;

  return (
    <section className="space-y-4" aria-label="Recurring tasks">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          Repeated work that creates itself: one issue from a template, once per period.
        </p>
        {add}
      </div>
      {list.isPending && <LoadingState label="Loading recurring tasks" />}
      {list.isError && (
        <Alert variant="error">
          Recurring tasks could not be loaded.{' '}
          <Button variant="ghost" size="sm" onClick={() => void list.refetch()}>
            Try again
          </Button>
        </Alert>
      )}
      {list.isSuccess && rules.length === 0 && (
        <Card>
          <EmptyState
            icon={CalendarClock}
            title="No recurring tasks yet"
            description="Set one up for the weekly report, the monthly review, anything your team repeats."
            action={add}
          />
        </Card>
      )}
      {list.isSuccess && rules.length > 0 && (
        <ul className="space-y-3" aria-label="Recurring tasks">
          {rules.map((r) => (
            <li key={r.id}>
              <Card className="space-y-2 p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-semibold">{r.name}</p>
                  <Badge>{STATUS_LABELS[r.status]}</Badge>
                  {!projectId && <Badge className="font-mono">{r.project.key}</Badge>}
                  <span className="text-[13px] text-muted-foreground">
                    {r.template ? r.template.name : 'Template deleted'}
                  </span>
                </div>
                <p className="text-[13px]">{r.summary}</p>
                <p className="text-[13px] text-muted-foreground">
                  {r.nextDueAt && r.status === 'active'
                    ? `Next run ${formatDateTime(r.nextDueAt, organization.timezone)}`
                    : r.status === 'ended'
                      ? 'No more runs'
                      : 'Not scheduled while paused'}
                  {' · '}
                  {r.lastRunAt && r.lastRunStatus
                    ? `Last: ${RUN_STATUS_LABELS[r.lastRunStatus].toLowerCase()} ${formatDateTime(r.lastRunAt, organization.timezone)}`
                    : 'Has not run yet'}
                </p>
                {r.paused && r.pauseReason && <Alert variant="error">{r.pauseReason}</Alert>}
                <div className="flex flex-wrap items-center gap-1">
                  <Button variant="ghost" size="sm" onClick={() => setHistory(r)}>
                    History
                  </Button>
                  {!archived && (
                    <>
                      <Button variant="ghost" size="sm" onClick={() => setEditing(r)}>
                        Edit
                      </Button>
                      {r.paused ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={busy === r.id}
                          onClick={() => act(r, () => recurringApi.resume(organization.id, r.id), 'Resumed')}
                        >
                          Resume
                        </Button>
                      ) : (
                        <>
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={busy === r.id}
                            onClick={() => act(r, () => recurringApi.pause(organization.id, r.id), 'Paused')}
                          >
                            Pause
                          </Button>
                          {r.status === 'active' && (
                            <Button
                              variant="ghost"
                              size="sm"
                              disabled={busy === r.id}
                              onClick={() =>
                                act(r, () => recurringApi.runNow(organization.id, r.id), 'Task created')
                              }
                            >
                              Run now
                            </Button>
                          )}
                        </>
                      )}
                      <Button variant="ghost" size="sm" onClick={() => setRemoving(r)}>
                        Delete
                      </Button>
                    </>
                  )}
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}

      {editing && (
        <RecurringFormDialog
          key={editing === 'new' ? 'new' : editing.id + editing.updatedAt}
          open
          onOpenChange={(open) => !open && setEditing(null)}
          projectId={editing === 'new' ? projectId! : editing.project.id}
          rule={editing === 'new' ? undefined : editing}
        />
      )}
      <RunsDialog rule={history} onOpenChange={(open) => !open && setHistory(null)} />
      <ConfirmationDialog
        open={removing !== null}
        onOpenChange={(open) => !open && setRemoving(null)}
        title="Delete this recurring task?"
        description={`“${removing?.name ?? ''}” will stop creating issues. Issues already created stay as they are.`}
        confirmLabel="Delete"
        onConfirm={async () => {
          if (!removing) return;
          await recurringApi.remove(organization.id, removing.id);
          await queryClient.invalidateQueries({ queryKey: recurringKey(organization.id) });
          toast.success('Recurring task deleted');
        }}
      />
    </section>
  );
}
