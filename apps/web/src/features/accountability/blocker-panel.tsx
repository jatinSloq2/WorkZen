'use client';

import { useMutation, useQuery } from '@tanstack/react-query';
import {
  BLOCKER_NOTE_MAX,
  BLOCKER_REASON_MAX,
  formatAge,
  type BlockerDto,
  type IssueDetailDto,
} from '@work/shared';
import { useState } from 'react';
import { toast } from 'sonner';
import { BentoCard } from '@/components/layout/bento';
import { LoadingState } from '@/components/layout/states';
import { TextareaField } from '@/components/text-field';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { IssuePicker } from '@/features/issues/issue-picker';
import type { PickedIssue } from '@/features/issues/issue-picker-model';
import { useOrg } from '@/features/organizations/org-context';
import { formatDateTime } from '@/lib/format';
import { blockersApi, issueBlockersKey } from './api';
import { fieldErrorsOf, messageOf, useAccountabilityRefresh } from './hooks';

function Row({ blocker, issueId }: { blocker: BlockerDto; issueId: string }) {
  const { organization } = useOrg();
  const refresh = useAccountabilityRefresh(organization.id);
  const [resolving, setResolving] = useState(false);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string>();
  const resolve = useMutation({
    mutationFn: () => blockersApi.resolve(organization.id, issueId, blocker.id, { note: note.trim() }),
    onSuccess: () => {
      toast.success('Blocker resolved');
      setResolving(false);
      refresh.all();
    },
    onError: (err) => setError(fieldErrorsOf(err).note ?? messageOf(err)),
  });
  const open = blocker.resolvedAt === null;
  return (
    <li className="space-y-1.5 px-3 py-2.5 text-[13px]">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={open ? 'danger' : 'success'}>{open ? 'Open' : 'Resolved'}</Badge>
        <span className="text-muted-foreground">
          Raised by {blocker.raisedBy?.name ?? 'a former member'} ·{' '}
          <time dateTime={blocker.raisedAt}>{formatDateTime(blocker.raisedAt, organization.timezone)}</time>
          {open && <> · open for {formatAge(blocker.ageHours)}</>}
        </span>
      </div>
      <p className="whitespace-pre-line">{blocker.reason}</p>
      {blocker.blockingIssue && (
        <p className="text-muted-foreground">
          Waiting on {blocker.blockingIssue.key}: {blocker.blockingIssue.title} (
          {blocker.blockingIssue.status.name})
        </p>
      )}
      {!open && (
        <p className="text-muted-foreground">
          Resolved by {blocker.resolvedBy?.name ?? 'a former member'}
          {blocker.resolvedAt && <> · {formatDateTime(blocker.resolvedAt, organization.timezone)}</>}
          {blocker.resolutionNote && <>: {blocker.resolutionNote}</>}
        </p>
      )}
      {open && blocker.canResolve && !resolving && (
        <Button size="sm" variant="secondary" onClick={() => setResolving(true)}>
          Resolve
        </Button>
      )}
      {resolving && (
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            setError(undefined);
            resolve.mutate();
          }}
        >
          <TextareaField
            label="How was it resolved?"
            rows={2}
            autoFocus
            maxLength={BLOCKER_NOTE_MAX}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            error={error}
          />
          <div className="flex gap-2">
            <Button type="submit" size="sm" loading={resolve.isPending}>
              Mark resolved
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setResolving(false)}>
              Cancel
            </Button>
          </div>
        </form>
      )}
    </li>
  );
}

export function BlockerPanel({ issue }: { issue: IssueDetailDto }) {
  const { organization } = useOrg();
  const refresh = useAccountabilityRefresh(organization.id);
  const q = useQuery({
    queryKey: issueBlockersKey(organization.id, issue.id),
    queryFn: () => blockersApi.forIssue(organization.id, issue.id),
  });
  const [raising, setRaising] = useState(false);
  const [reason, setReason] = useState('');
  const [blocking, setBlocking] = useState<PickedIssue | null>(null);
  const [error, setError] = useState<string>();
  const [blockingError, setBlockingError] = useState<string>();
  const raise = useMutation({
    mutationFn: () =>
      blockersApi.raise(organization.id, issue.id, {
        reason: reason.trim(),
        ...(blocking ? { blockingIssueId: blocking.id } : {}),
      }),
    onSuccess: () => {
      toast.success('Blocker raised');
      setRaising(false);
      setReason('');
      setBlocking(null);
      refresh.all();
    },
    onError: (err) => {
      const fields = fieldErrorsOf(err);
      setBlockingError(fields.blockingIssueId);
      setError(fields.reason ?? (fields.blockingIssueId ? undefined : messageOf(err)));
    },
  });

  const data = q.data;
  return (
    <BentoCard
      span={12}
      title="Blockers"
      description="A blocked issue cannot move forward until its blockers are resolved. It can still move back."
      action={data?.blocked ? <Badge tone="danger">Blocked</Badge> : undefined}
    >
      {q.isError ? (
        <Alert variant="error">
          Could not load blockers.{' '}
          <Button variant="link"
            className="h-auto p-0 align-baseline text-[length:inherit] underline font-semibold" onClick={() => q.refetch()}>
            Try again
          </Button>
        </Alert>
      ) : q.isPending || !data ? (
        <LoadingState label="Loading blockers" />
      ) : (
        <div className="space-y-3">
          {data.blockers.length === 0 ? (
            <p className="text-[13px] text-muted-foreground">Nothing is blocking this issue.</p>
          ) : (
            <ul className="divide-y divide-divider rounded-card border border-border">
              {data.blockers.map((b) => (
                <Row key={b.id} blocker={b} issueId={issue.id} />
              ))}
            </ul>
          )}
          {data.canRaise &&
            (raising ? (
              <form
                className="space-y-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  setError(undefined);
                  setBlockingError(undefined);
                  raise.mutate();
                }}
              >
                <TextareaField
                  label="What is blocking this?"
                  rows={2}
                  autoFocus
                  maxLength={BLOCKER_REASON_MAX}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  error={error}
                />
                {blocking ? (
                  <p className="flex flex-wrap items-center gap-2 text-[13px]">
                    <span className="text-muted-foreground">Waiting on</span>
                    <span className="font-mono font-semibold">{blocking.key}</span>
                    <span className="max-w-64 truncate">{blocking.title}</span>
                    <Button type="button" size="sm" variant="ghost" onClick={() => setBlocking(null)}>
                      Clear
                    </Button>
                  </p>
                ) : (
                  <IssuePicker
                    label="Waiting on another issue (optional)"
                    excludeIds={[issue.id]}
                    onSelect={setBlocking}
                    error={blockingError}
                  />
                )}
                <div className="flex gap-2">
                  <Button type="submit" size="sm" loading={raise.isPending}>
                    Raise blocker
                  </Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setRaising(false)}>
                    Cancel
                  </Button>
                </div>
              </form>
            ) : (
              <Button size="sm" variant="secondary" onClick={() => setRaising(true)}>
                Raise a blocker
              </Button>
            ))}
        </div>
      )}
    </BentoCard>
  );
}
