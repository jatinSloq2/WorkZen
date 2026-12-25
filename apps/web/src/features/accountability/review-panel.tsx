'use client';

import { useMutation, useQuery } from '@tanstack/react-query';
import {
  CHANGES_REASON_MAX,
  REVIEW_COMMENT_MAX,
  REVIEW_KIND_LABELS,
  type IssueDetailDto,
  type ReviewEntryDto,
} from '@work/shared';
import { useState } from 'react';
import { toast } from 'sonner';
import { BentoCard } from '@/components/layout/bento';
import { LoadingState } from '@/components/layout/states';
import { TextareaField } from '@/components/text-field';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { PersonField } from '@/features/projects/person-field';
import { useOrg } from '@/features/organizations/org-context';
import { formatDateTime } from '@/lib/format';
import { reviewKey, reviewsApi } from './api';
import { fieldErrorsOf, messageOf, useAccountabilityRefresh } from './hooks';

const KIND_TONE = { requested: 'info', approved: 'success', changes_requested: 'warning' } as const;

function Entry({ entry }: { entry: ReviewEntryDto }) {
  const { organization } = useOrg();
  return (
    <li className="space-y-1 px-3 py-2.5 text-[13px]">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={KIND_TONE[entry.kind]}>{REVIEW_KIND_LABELS[entry.kind]}</Badge>
        {entry.stale && <Badge tone="neutral">Out of date: work went back to In Progress</Badge>}
        {entry.selfApproved && <Badge tone="warning">Approved by the person who did the work</Badge>}
        <span className="text-muted-foreground">
          {entry.by?.name ?? 'Former member'}
          {entry.kind === 'requested' && entry.reviewer && <> asked {entry.reviewer.name}</>}
          {' · '}
          <time dateTime={entry.createdAt}>{formatDateTime(entry.createdAt, organization.timezone)}</time>
        </span>
      </div>
      {entry.comment ? (
        <p className="whitespace-pre-line">{entry.comment}</p>
      ) : (
        <p className="text-subtle">No comment.</p>
      )}
    </li>
  );
}

/** Review status, the actions this person may take, and the full history with who, when, why. */
export function ReviewPanel({ issue }: { issue: IssueDetailDto }) {
  const { organization } = useOrg();
  const refresh = useAccountabilityRefresh(organization.id);
  const panel = useQuery({
    queryKey: reviewKey(organization.id, issue.id),
    queryFn: () => reviewsApi.get(organization.id, issue.id),
  });
  const [mode, setMode] = useState<'submit' | 'decide' | null>(null);
  const [comment, setComment] = useState('');
  const [reviewer, setReviewer] = useState<{ id: string; name: string } | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const close = () => {
    setMode(null);
    setComment('');
    setReviewer(null);
    setErrors({});
  };
  const done = (message: string) => {
    toast.success(message);
    close();
    refresh.all();
  };
  const onError = (err: unknown) => {
    const fields = fieldErrorsOf(err);
    setErrors(Object.keys(fields).length > 0 ? fields : { form: messageOf(err) });
  };

  const submit = useMutation({
    mutationFn: () =>
      reviewsApi.submit(organization.id, issue.id, {
        reviewerId: reviewer?.id ?? null,
        comment: comment.trim() || null,
      }),
    onSuccess: () => done('Review requested'),
    onError,
  });
  const decide = useMutation({
    mutationFn: (decision: 'approved' | 'changes_requested') =>
      reviewsApi.decide(organization.id, issue.id, { decision, comment: comment.trim() || null }),
    onSuccess: (_, decision) =>
      done(decision === 'approved' ? 'Approved' : 'Changes requested: back to In Progress'),
    onError,
  });

  const data = panel.data;
  return (
    <BentoCard span={12} title="Review" description="Every decision shows who made it, when and why.">
      {panel.isError ? (
        <Alert variant="error">
          Could not load the review.{' '}
          <Button variant="link"
            className="h-auto p-0 align-baseline text-[length:inherit] underline font-semibold" onClick={() => panel.refetch()}>
            Try again
          </Button>
        </Alert>
      ) : panel.isPending || !data ? (
        <LoadingState label="Loading review" />
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 text-[13px]">
            {data.approval ? (
              <Badge tone="success">Approved by {data.approval.by?.name ?? 'a former member'}</Badge>
            ) : data.pending ? (
              <Badge tone="info">Waiting for a decision</Badge>
            ) : (
              <Badge tone="neutral">No current approval</Badge>
            )}
            {!data.reviewRequired && (
              <span className="text-muted-foreground">This project does not require a review.</span>
            )}
            {data.allowSelfApproval && (
              <span className="text-muted-foreground">This project lets people approve their own work.</span>
            )}
          </div>

          {data.access.note && <Alert variant="info">{data.access.note}</Alert>}
          {data.access.selfApprovalBlocked && (
            <Alert variant="info">
              This is your own work, so someone else needs to approve it.
            </Alert>
          )}

          {mode === null && (data.access.canSubmit || data.access.canApprove || data.access.canRequestChanges) && (
            <div className="flex flex-wrap gap-2">
              {data.access.canSubmit && (
                <Button size="sm" onClick={() => setMode('submit')}>
                  Submit for review
                </Button>
              )}
              {(data.access.canApprove || data.access.canRequestChanges) && (
                <Button size="sm" onClick={() => setMode('decide')}>
                  Give a decision
                </Button>
              )}
            </div>
          )}

          {mode === 'submit' && (
            <form
              className="space-y-3 rounded-card border border-border p-3"
              onSubmit={(e) => {
                e.preventDefault();
                setErrors({});
                submit.mutate();
              }}
            >
              <PersonField
                label="Reviewer"
                value={reviewer}
                emptyText="The issue’s reviewer, or anyone allowed to review"
                onChange={setReviewer}
                error={errors.reviewerId}
              />
              <TextareaField
                label="Note for the reviewer (optional)"
                rows={3}
                maxLength={REVIEW_COMMENT_MAX}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                error={errors.comment}
              />
              {errors.form && <p className="text-[13px] text-danger" role="alert">{errors.form}</p>}
              <div className="flex gap-2">
                <Button type="submit" size="sm" loading={submit.isPending}>
                  Submit for review
                </Button>
                <Button type="button" size="sm" variant="ghost" onClick={close}>
                  Cancel
                </Button>
              </div>
            </form>
          )}

          {mode === 'decide' && (
            <div className="space-y-3 rounded-card border border-border p-3">
              <TextareaField
                label="Comment"
                rows={3}
                maxLength={Math.max(REVIEW_COMMENT_MAX, CHANGES_REASON_MAX)}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                error={errors.comment}
                hint={`Optional for an approval. Required to ask for changes (up to ${CHANGES_REASON_MAX} characters); it is also the reason the work goes back to In Progress.`}
              />
              {errors.form && <p className="text-[13px] text-danger" role="alert">{errors.form}</p>}
              <div className="flex flex-wrap gap-2">
                {data.access.canApprove && (
                  <Button size="sm" loading={decide.isPending} onClick={() => decide.mutate('approved')}>
                    Approve
                  </Button>
                )}
                {data.access.canRequestChanges && (
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={decide.isPending}
                    onClick={() => decide.mutate('changes_requested')}
                  >
                    Request changes
                  </Button>
                )}
                <Button size="sm" variant="ghost" onClick={close}>
                  Cancel
                </Button>
              </div>
            </div>
          )}

          <section aria-label="Review history">
            <h4 className="mb-1.5 text-[13px] font-semibold">History</h4>
            {data.history.length === 0 ? (
              <p className="text-[13px] text-muted-foreground">No review yet.</p>
            ) : (
              <ul className="divide-y divide-divider rounded-card border border-border">
                {data.history.map((e) => (
                  <Entry key={e.id} entry={e} />
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </BentoCard>
  );
}
