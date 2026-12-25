'use client';

import { useMutation, useQuery } from '@tanstack/react-query';
import {
  WORK_LOG_NOTE_MAX,
  WORK_LOG_REASON_MAX,
  formatMinutes,
  parseDuration,
  type IssueDetailDto,
  type WorkLogDto,
  type WorkLogEditDto,
} from '@work/shared';
import { useState } from 'react';
import { toast } from 'sonner';
import { BentoCard } from '@/components/layout/bento';
import { LoadingState } from '@/components/layout/states';
import { TextField, TextareaField } from '@/components/text-field';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DatePicker } from '@/components/ui/date-picker';
import { Label } from '@/components/ui/label';
import { useOrg } from '@/features/organizations/org-context';
import { formatDateOnly, formatDateTime, formatHours } from '@/lib/format';
import { issueWorkLogsKey, timerApi, timerKey, workLogsApi } from './api';
import { messageOf, useAccountabilityRefresh } from './hooks';

/** Start or stop the timer for this issue. One timer runs per person, across all issues. */
export function IssueTimerButton({ issue }: { issue: IssueDetailDto }) {
  const { organization } = useOrg();
  const refresh = useAccountabilityRefresh(organization.id);
  const timer = useQuery({
    queryKey: timerKey(organization.id),
    queryFn: () => timerApi.state(organization.id),
  });
  const start = useMutation({
    mutationFn: () => timerApi.start(organization.id, issue.id),
    onSuccess: () => {
      toast.success('Timer started');
      void refresh.time();
    },
    onError: (err) => toast.error(messageOf(err, 'Could not start the timer')),
  });
  const stop = useMutation({
    mutationFn: () => timerApi.stop(organization.id, {}),
    onSuccess: () => {
      toast.success('Timer stopped and time logged');
      void refresh.time();
    },
    onError: (err) => toast.error(messageOf(err, 'Could not stop the timer')),
  });
  if (!timer.data) return null;
  const running = timer.data.timer;
  if (running && running.issue.id === issue.id) {
    return (
      <Button size="sm" variant="secondary" loading={stop.isPending} onClick={() => stop.mutate()}>
        Stop timer
      </Button>
    );
  }
  return (
    <Button
      size="sm"
      variant="secondary"
      loading={start.isPending}
      disabled={Boolean(running)}
      onClick={() => start.mutate()}
    >
      Start timer
    </Button>
  );
}

function History({ logId }: { logId: string }) {
  const { organization } = useOrg();
  const q = useQuery({
    queryKey: ['accountability', organization.id, 'work-log-history', logId],
    queryFn: () => workLogsApi.history(organization.id, logId),
  });
  if (q.isPending) return <LoadingState label="Loading history" className="p-2" />;
  if (q.isError) return <p className="text-[13px] text-danger">Could not load the history.</p>;
  if (q.data.length === 0) return <p className="text-[13px] text-muted-foreground">No changes.</p>;
  const label = (e: WorkLogEditDto) =>
    e.action === 'deleted' ? 'Deleted' : e.action === 'confirmed' ? 'Confirmed as it was' : 'Changed';
  return (
    <ul className="space-y-1 text-[13px]">
      {q.data.map((e) => (
        <li key={e.id} className="text-muted-foreground">
          {label(e)} by {e.editor?.name ?? 'a former member'}
          {e.correction && ' (admin correction)'} ·{' '}
          {formatDateTime(e.createdAt, organization.timezone)}. Before:{' '}
          {formatMinutes(e.previous.minutes)} on {formatDateOnly(e.previous.workDate)}
          {e.previous.note ? `, “${e.previous.note}”` : ''}
          {e.reason ? `. Reason: ${e.reason}` : ''}
        </li>
      ))}
    </ul>
  );
}

function LogRow({ log, issueId }: { log: WorkLogDto; issueId: string }) {
  const { organization } = useOrg();
  const refresh = useAccountabilityRefresh(organization.id);
  const [editing, setEditing] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [duration, setDuration] = useState(formatMinutes(log.minutes));
  const [date, setDate] = useState(log.workDate);
  const [note, setNote] = useState(log.note ?? '');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string>();
  void issueId;

  const done = (message: string) => {
    toast.success(message);
    setEditing(false);
    setError(undefined);
    void refresh.time();
  };
  const save = useMutation({
    mutationFn: () => {
      const minutes = parseDuration(duration);
      if (minutes === null) throw new Error('Enter a time like 1h 30m, 45m or 1.5');
      return workLogsApi.update(organization.id, log.id, {
        minutes,
        workDate: date,
        note: note.trim() || null,
        ...(reason.trim() ? { reason: reason.trim() } : {}),
      });
    },
    onSuccess: () => done('Time saved'),
    onError: (err) => setError(err instanceof Error && !('status' in err) ? err.message : messageOf(err)),
  });
  const confirm = useMutation({
    mutationFn: () => workLogsApi.update(organization.id, log.id, { confirm: true }),
    onSuccess: () => done('Time confirmed'),
    onError: (err) => toast.error(messageOf(err)),
  });
  const remove = useMutation({
    mutationFn: () => workLogsApi.remove(organization.id, log.id, reason.trim() ? { reason: reason.trim() } : {}),
    onSuccess: () => done('Entry deleted'),
    onError: (err) => setError(messageOf(err)),
  });

  return (
    <li className="space-y-1.5 px-3 py-2.5 text-[13px]">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold tabular-nums">{formatMinutes(log.minutes)}</span>
        <span className="text-muted-foreground">
          {log.member?.name ?? 'Former member'} · {formatDateOnly(log.workDate)}
        </span>
        {log.source === 'timer' && <Badge>Timer</Badge>}
        {log.needsReview && <Badge tone="warning">Check this time</Badge>}
        {log.edited && <Badge>Edited</Badge>}
        <span className="ml-auto flex gap-1">
          {log.edited && (
            <Button size="sm" variant="ghost" aria-expanded={showHistory} onClick={() => setShowHistory((v) => !v)}>
              History
            </Button>
          )}
          {log.canEdit && !editing && (
            <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>
              {log.isCorrection ? 'Correct' : 'Edit'}
            </Button>
          )}
        </span>
      </div>
      {log.note && !editing && <p className="text-muted-foreground">{log.note}</p>}
      {log.needsReview && log.canEdit && !editing && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-muted-foreground">
            The timer was stopped automatically. Fix the time, or keep it as it is.
          </span>
          <Button size="sm" variant="secondary" loading={confirm.isPending} onClick={() => confirm.mutate()}>
            Keep as it is
          </Button>
        </div>
      )}
      {showHistory && <History logId={log.id} />}
      {editing && (
        <form
          className="space-y-3 rounded-card border border-border p-3"
          onSubmit={(e) => {
            e.preventDefault();
            setError(undefined);
            save.mutate();
          }}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <TextField label="Time spent" value={duration} onChange={(e) => setDuration(e.target.value)} hint="1h 30m, 45m or 1.5 (hours)" />
            <div className="space-y-1.5">
              <Label htmlFor={`wl-date-${log.id}`}>Day</Label>
              <DatePicker id={`wl-date-${log.id}`} value={date} onChange={(v) => v && setDate(v)} />
            </div>
          </div>
          <TextareaField label="Note (optional)" rows={2} maxLength={WORK_LOG_NOTE_MAX} value={note} onChange={(e) => setNote(e.target.value)} />
          {log.isCorrection && (
            <TextField
              label="Reason for the correction"
              maxLength={WORK_LOG_REASON_MAX}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              hint="Required. It is saved in the entry’s history."
            />
          )}
          {error && <p className="text-[13px] text-danger" role="alert">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="sm" loading={save.isPending}>Save</Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>
            <Button type="button" size="sm" variant="destructive-ghost" loading={remove.isPending} onClick={() => remove.mutate()}>
              Delete entry
            </Button>
          </div>
        </form>
      )}
    </li>
  );
}

export function WorkLogPanel({ issue }: { issue: IssueDetailDto }) {
  const { organization } = useOrg();
  const refresh = useAccountabilityRefresh(organization.id);
  const q = useQuery({
    queryKey: issueWorkLogsKey(organization.id, issue.id),
    queryFn: () => workLogsApi.forIssue(organization.id, issue.id),
  });
  const [adding, setAdding] = useState(false);
  const [duration, setDuration] = useState('');
  const [date, setDate] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string>();
  const add = useMutation({
    mutationFn: () => {
      const minutes = parseDuration(duration);
      if (minutes === null) throw new Error('Enter a time like 1h 30m, 45m or 1.5');
      return workLogsApi.create(organization.id, issue.id, {
        minutes,
        ...(date ? { workDate: date } : {}),
        note: note.trim() || null,
      });
    },
    onSuccess: () => {
      toast.success('Time logged');
      setAdding(false);
      setDuration('');
      setDate('');
      setNote('');
      void refresh.time();
    },
    onError: (err) => setError(err instanceof Error && !('status' in err) ? err.message : messageOf(err)),
  });

  const data = q.data;
  return (
    <BentoCard
      span={12}
      title="Time"
      description="Logged time is for accuracy. It never changes the estimate."
      action={<IssueTimerButton issue={issue} />}
    >
      {q.isError ? (
        <Alert variant="error">
          Could not load time.{' '}
          <Button variant="link"
            className="h-auto p-0 align-baseline text-[length:inherit] underline font-semibold" onClick={() => q.refetch()}>
            Try again
          </Button>
        </Alert>
      ) : q.isPending || !data ? (
        <LoadingState label="Loading time" />
      ) : (
        <div className="space-y-3">
          <p className="text-[13px] tabular-nums">
            Total logged: <strong>{formatMinutes(data.totalMinutes)}</strong>
            {' · '}Yours: {formatMinutes(data.mineMinutes)}
            {' · '}
            {data.estimateHours !== null ? `Estimate: ${formatHours(data.estimateHours)} h` : 'No estimate'}
          </p>
          {data.logs.length === 0 ? (
            <p className="text-[13px] text-muted-foreground">No time logged yet.</p>
          ) : (
            <ul className="divide-y divide-divider rounded-card border border-border">
              {data.logs.map((l) => (
                <LogRow key={l.id} log={l} issueId={issue.id} />
              ))}
            </ul>
          )}
          {!data.showsOthers && data.logs.length > 0 && (
            <p className="text-xs text-subtle">Only your own entries are listed.</p>
          )}
          {data.canLog &&
            (adding ? (
              <form
                className="space-y-3 rounded-card border border-border p-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  setError(undefined);
                  add.mutate();
                }}
              >
                <div className="grid gap-3 sm:grid-cols-2">
                  <TextField label="Time spent" autoFocus value={duration} onChange={(e) => setDuration(e.target.value)} hint="1h 30m, 45m or 1.5 (hours)" />
                  <div className="space-y-1.5">
                    <Label htmlFor="wl-new-date">Day (today if empty)</Label>
                    <DatePicker id="wl-new-date" clearable value={date} onChange={setDate} />
                  </div>
                </div>
                <TextareaField label="Note (optional)" rows={2} maxLength={WORK_LOG_NOTE_MAX} value={note} onChange={(e) => setNote(e.target.value)} />
                {error && <p className="text-[13px] text-danger" role="alert">{error}</p>}
                <div className="flex gap-2">
                  <Button type="submit" size="sm" loading={add.isPending}>Log time</Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setAdding(false)}>Cancel</Button>
                </div>
              </form>
            ) : (
              <Button size="sm" variant="secondary" onClick={() => setAdding(true)}>
                Log time
              </Button>
            ))}
        </div>
      )}
    </BentoCard>
  );
}
