'use client';

import { useMutation, useQuery } from '@tanstack/react-query';
import {
  ISSUE_PRIORITIES,
  ISSUE_PRIORITY_LABELS,
  isEpicType,
  type IssueDetailDto,
  type IssuePriority,
  type UpdateIssueForm,
} from '@work/shared';
import { ArrowLeft, Copy, FolderInput, GitMerge, Pencil, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { BentoCard, BentoGrid } from '@/components/layout/bento';
import { PageContainer } from '@/components/layout/page';
import { EmptyState, LoadingState } from '@/components/layout/states';
import { TextareaField, TextField } from '@/components/text-field';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DatePicker } from '@/components/ui/date-picker';
import { Label } from '@/components/ui/label';
import { SelectField } from '@/components/ui/select';
import { useMe } from '@/features/auth/hooks';
import { issuesApi } from '@/features/issues/api';
import { AssigneeField } from '@/features/issues/assignee-field';
import { AssignCapacityHint } from '@/features/workload/assign-capacity-hint';
import { IssueStatusBadge, TypeIcon } from '@/features/issues/badges';
import { issueKey, useIssueCache, useIssueMeta } from '@/features/issues/hooks';
import { useStatusChange } from '@/features/issues/status-change';
import { ActiveIssue } from '@/features/workspace/actions';
import { LabelsPicker } from '@/features/issues/labels-picker';
import { DiscussionPanel } from '@/features/collaboration/discussion-panel';
import { DevelopmentPanel } from '@/features/github/development-panel';
import { LinksPanel } from '@/features/issues/links-panel';
import { ParentField } from '@/features/issues/parent-field';
import { SubtasksPanel } from '@/features/issues/subtasks-panel';
import { CloneDialog, MergeDialog, MoveDialog } from '@/features/issues/transfer-dialogs';
import { IssueFieldsCard } from '@/features/custom-fields/issue-fields-card';
import { workspacePath } from '@/features/navigation/nav';
import { BlockerPanel } from '@/features/accountability/blocker-panel';
import { ReviewPanel } from '@/features/accountability/review-panel';
import { WorkLogPanel } from '@/features/accountability/work-log-panel';
import { useOrg } from '@/features/organizations/org-context';
import { PersonField } from '@/features/projects/person-field';
import { ApiError } from '@/lib/api-client';
import { formatDate, formatHours } from '@/lib/format';

export function IssueScreen() {
  const { issueKey: ref } = useParams<{ issueKey: string }>();
  const { organization } = useOrg();
  const back = workspacePath(organization.slug, '/issues');

  const issue = useQuery({
    queryKey: issueKey(organization.id, ref),
    queryFn: () => issuesApi.get(organization.id, ref),
    retry: (count, err) => !(err instanceof ApiError && err.status === 404) && count < 2,
  });

  if (issue.isPending) return <LoadingState label="Loading issue" />;
  if (issue.isError) {
    const missing = issue.error instanceof ApiError && issue.error.status === 404;
    return (
      <PageContainer>
        <EmptyState
          title={missing ? 'This issue does not exist' : 'We couldn’t load this issue'}
          description={
            missing ? 'It may have been deleted, or you may not have access to it.' : undefined
          }
          action={
            missing ? (
              <Button asChild>
                <Link href={back}>Back to issues</Link>
              </Button>
            ) : (
              <Button onClick={() => issue.refetch()}>Try again</Button>
            )
          }
        />
      </PageContainer>
    );
  }
  return <IssueView issue={issue.data} requestedRef={ref} />;
}

function IssueView({ issue, requestedRef }: { issue: IssueDetailDto; requestedRef: string }) {
  const { organization } = useOrg();
  const router = useRouter();
  const cache = useIssueCache(organization.id);
  const meta = useIssueMeta(organization.id);
  const me = useMe();
  const [editingTitle, setEditingTitle] = useState(false);
  const [title, setTitle] = useState(issue.title);
  const [editingText, setEditingText] = useState(false);
  const [description, setDescription] = useState(issue.description ?? '');
  const [estimate, setEstimate] = useState(
    issue.estimateHours === null ? '' : String(issue.estimateHours),
  );
  const [confirmDelete, setConfirmDelete] = useState(false);
  // Phase 10: a new assignee waits here while their workload is shown, until it is confirmed.
  const [pendingAssignee, setPendingAssignee] = useState<{ id: string; name: string } | null>(null);
  const [fieldError, setFieldError] = useState<Record<string, string>>({});
  const edit = issue.access.canEdit;
  const [dialog, setDialog] = useState<'clone' | 'move' | 'merge' | null>(null);

  // The old key of a moved issue still opens it. Show the address it lives at now.
  useEffect(() => {
    const isId = /^[0-9a-f]{8}-/i.test(requestedRef);
    if (!isId && requestedRef.toUpperCase() !== issue.key.toUpperCase()) {
      router.replace(workspacePath(organization.slug, `/issues/${issue.key}`));
    }
  }, [requestedRef, issue.key, organization.slug, router]);

  const update = useMutation({
    mutationFn: (body: UpdateIssueForm) =>
      issuesApi.update(organization.id, issue.id, body as never),
    onSuccess: (updated) => {
      cache.set(updated);
      setFieldError({});
      setEditingTitle(false);
      setEditingText(false);
    },
    onError: (err) => {
      if (err instanceof ApiError && err.fieldErrors) {
        const next: Record<string, string> = {};
        for (const [k, v] of Object.entries(err.fieldErrors)) next[k] = v[0] ?? '';
        setFieldError(next);
      }
      toast.error(err instanceof ApiError ? err.message : 'Could not save the change');
      // Put the fields back to what is stored.
      setEstimate(issue.estimateHours === null ? '' : String(issue.estimateHours));
    },
  });
  const assign = useMutation({
    mutationFn: (assigneeId: string | null) =>
      issuesApi.assign(organization.id, issue.id, { assigneeId }),
    onSuccess: (updated) => {
      setPendingAssignee(null);
      cache.set(updated);
    },
    onError: (err) => {
      setFieldError({
        assigneeId:
          err instanceof ApiError
            ? (err.fieldErrors?.assigneeId?.[0] ?? err.message)
            : 'Could not assign',
      });
    },
  });
  // Moves that go back ask for a reason in the shared dialog, then retry (see useStatusChange).
  const statusChange = useStatusChange(organization.id);
  const remove = useMutation({
    mutationFn: () => issuesApi.remove(organization.id, issue.id),
    onSuccess: () => {
      cache.refresh();
      toast.success(`${issue.key} moved to the trash`);
      router.push(
        issue.parent
          ? workspacePath(organization.slug, `/issues/${issue.parent.key}`)
          : workspacePath(organization.slug, `/projects/${issue.project.id}`),
      );
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not delete it'),
  });

  const saveEstimate = () => {
    const trimmed = estimate.trim();
    const value = trimmed === '' ? null : Number(trimmed);
    if (value !== null && Number.isNaN(value)) {
      setFieldError({ estimateHours: 'Enter the estimate as a number of hours' });
      return;
    }
    if (value !== issue.estimateHours) update.mutate({ estimateHours: value });
  };

  return (
    <PageContainer>
      {statusChange.dialog}
      <ActiveIssue issue={issue} />
      <Link
        href={
          issue.parent
            ? workspacePath(organization.slug, `/issues/${issue.parent.key}`)
            : workspacePath(organization.slug, `/projects/${issue.project.id}`)
        }
        className="inline-flex items-center gap-1.5 text-[13px] text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" aria-hidden />
        {issue.parent ? `${issue.parent.key}: ${issue.parent.title}` : issue.project.name}
      </Link>

      <header className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <Badge className="font-mono">{issue.key}</Badge>
          <TypeIcon type={issue.type} />
          <span className="text-[13px] text-muted-foreground">{issue.type.name}</span>
          <IssueStatusBadge status={issue.status} />
          {issue.overdue && <Badge tone="danger">Overdue</Badge>}
        </div>
        {editingTitle ? (
          <form
            className="flex flex-wrap items-start gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              update.mutate({ title });
            }}
          >
            <div className="min-w-64 flex-1">
              <TextField
                label="Title"
                autoFocus
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                error={fieldError.title}
              />
            </div>
            <Button type="submit" loading={update.isPending} className="mt-[1.65rem]">
              Save
            </Button>
            <Button
              variant="ghost"
              className="mt-[1.65rem]"
              onClick={() => {
                setTitle(issue.title);
                setEditingTitle(false);
              }}
            >
              Cancel
            </Button>
          </form>
        ) : (
          <div className="flex flex-wrap items-start justify-between gap-3">
            <h1 className="min-w-0 text-[1.75rem] font-bold leading-tight tracking-tight sm:text-[2rem]">
              {issue.title}
            </h1>
            <div className="flex flex-wrap gap-2">
              {issue.access.canClone && (
                <Button variant="secondary" size="sm" onClick={() => setDialog('clone')}>
                  <Copy className="size-4" aria-hidden /> Clone
                </Button>
              )}
              {issue.access.canMove && (
                <Button variant="secondary" size="sm" onClick={() => setDialog('move')}>
                  <FolderInput className="size-4" aria-hidden /> Move
                </Button>
              )}
              {issue.access.canMerge && (
                <Button variant="secondary" size="sm" onClick={() => setDialog('merge')}>
                  <GitMerge className="size-4" aria-hidden /> Merge
                </Button>
              )}
              {edit && (
                <Button variant="secondary" size="sm" onClick={() => setEditingTitle(true)}>
                  <Pencil className="size-4" aria-hidden /> Edit title
                </Button>
              )}
              {issue.access.canDelete && (
                <Button
                  variant="destructive-ghost"
                  size="sm"
                  onClick={() => setConfirmDelete(true)}
                >
                  <Trash2 className="size-4" aria-hidden /> Delete
                </Button>
              )}
            </div>
          </div>
        )}
      </header>

      {issue.mergedInto && (
        <Alert variant="warning">
          This issue was merged into{' '}
          <Link
            className="font-semibold underline"
            href={workspacePath(organization.slug, `/issues/${issue.mergedInto.key}`)}
          >
            {issue.mergedInto.key}: {issue.mergedInto.title}
          </Link>
          . It is read-only; continue the work there.
        </Alert>
      )}
      {issue.projectArchived && (
        <Alert variant="warning">
          The project {issue.project.name} is archived, so this issue is read-only. Restore the
          project to change it.
        </Alert>
      )}

      <BentoGrid>
        <div className="space-y-4 md:col-span-6 xl:col-span-8">
          <BentoGrid className="xl:grid-cols-1 md:grid-cols-1">
            <BentoCard
              span={12}
              title="Description"
              action={
                edit &&
                !editingText && (
                  <Button size="sm" variant="secondary" onClick={() => setEditingText(true)}>
                    <Pencil className="size-4" aria-hidden /> Edit
                  </Button>
                )
              }
            >
              {editingText ? (
                <form
                  className="space-y-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    update.mutate({ description });
                  }}
                >
                  <TextareaField
                    label="Description"
                    rows={8}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    error={fieldError.description}
                  />
                  <div className="flex gap-2">
                    <Button type="submit" loading={update.isPending}>
                      Save
                    </Button>
                    <Button
                      variant="ghost"
                      onClick={() => {
                        setDescription(issue.description ?? '');
                        setEditingText(false);
                      }}
                    >
                      Cancel
                    </Button>
                  </div>
                </form>
              ) : (
                <p className="whitespace-pre-line text-[13px] text-muted-foreground">
                  {issue.description ?? 'No description yet.'}
                </p>
              )}
            </BentoCard>
            <IssueFieldsCard issue={issue} />
            <SubtasksPanel issue={issue} />
            <LinksPanel issue={issue} />
            <DevelopmentPanel issueKey={issue.key} />
            <ReviewPanel issue={issue} />
            <BlockerPanel issue={issue} />
            <WorkLogPanel issue={issue} />
            <DiscussionPanel issue={issue} />
          </BentoGrid>
        </div>

        <BentoCard span={4} variant="neo" title="Details">
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="d-type">Type</Label>
              <SelectField
                id="d-type"
                value={issue.type.id}
                disabled={!edit}
                onValueChange={(v) => update.mutate({ typeId: v })}
                options={(meta.data?.types ?? [issue.type]).map((t) => ({
                  value: t.id,
                  label: t.name,
                }))}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="d-priority">Priority</Label>
              <SelectField
                id="d-priority"
                value={issue.priority}
                disabled={!edit}
                onValueChange={(v) => update.mutate({ priority: v as IssuePriority })}
                options={ISSUE_PRIORITIES.map((p) => ({
                  value: p,
                  label: ISSUE_PRIORITY_LABELS[p],
                }))}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Status</Label>
              {issue.access.canTransition ? (
                <SelectField
                  id="d-status"
                  value={issue.status.id}
                  disabled={statusChange.pending}
                  onValueChange={(v) => void statusChange.change(issue.id, v)}
                  options={(meta.data?.statuses ?? [issue.status]).map((s) => ({
                    value: s.id,
                    label: s.name,
                  }))}
                />
              ) : (
                <div>
                  <IssueStatusBadge status={issue.status} />
                </div>
              )}
              {issue.progress && (
                <p className="text-xs text-subtle">
                  {issue.progress.done} of {issue.progress.total} child issues done
                </p>
              )}
            </div>

            {!isEpicType(issue.type) && <ParentField issue={issue} />}

            {issue.access.canAssign ? (
              <div className="space-y-2">
                <AssigneeField
                  value={pendingAssignee ?? issue.assignee}
                  onChange={(p) => {
                    if (p === null) {
                      setPendingAssignee(null);
                      assign.mutate(null);
                    } else if (p.id === issue.assignee?.id) {
                      setPendingAssignee(null);
                    } else {
                      setPendingAssignee(p);
                    }
                  }}
                  myName={me.data?.name ?? 'Me'}
                  error={fieldError.assigneeId}
                />
                {pendingAssignee && (
                  <>
                    <AssignCapacityHint
                      assigneeId={pendingAssignee.id}
                      issueId={issue.id}
                      estimateHours={issue.estimateHours}
                      dueDate={issue.dueDate}
                    />
                    <div className="flex gap-2">
                      <Button
                        size="sm"
                        disabled={assign.isPending}
                        onClick={() => assign.mutate(pendingAssignee.id)}
                      >
                        {assign.isPending ? 'Assigning…' : `Assign to ${pendingAssignee.name}`}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          setPendingAssignee(null);
                          setFieldError({});
                        }}
                      >
                        Cancel
                      </Button>
                    </div>
                  </>
                )}
              </div>
            ) : (
              <div className="space-y-1.5">
                <Label>Assignee</Label>
                <p className="text-[13px]">{issue.assignee?.name ?? 'Unassigned'}</p>
              </div>
            )}

            {edit ? (
              <PersonField
                label="Reviewer"
                value={issue.reviewer}
                emptyText="No reviewer"
                onChange={(p) => update.mutate({ reviewerId: p?.id ?? null })}
                error={fieldError.reviewerId}
              />
            ) : (
              <div className="space-y-1.5">
                <Label>Reviewer</Label>
                <p className="text-[13px]">{issue.reviewer?.name ?? 'No reviewer'}</p>
              </div>
            )}

            <div className="space-y-1.5">
              <Label>Labels</Label>
              <LabelsPicker
                value={issue.labels.map((l) => l.id)}
                disabled={!edit}
                onChange={(ids) => update.mutate({ labelIds: ids })}
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-1">
              <div className="space-y-1.5">
                <Label htmlFor="d-start">Start date</Label>
                <DatePicker
                  id="d-start"
                  clearable
                  disabled={!edit}
                  value={issue.startDate ?? ''}
                  onChange={(v) => update.mutate({ startDate: v || null })}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="d-due">Due date</Label>
                <DatePicker
                  id="d-due"
                  clearable
                  disabled={!edit}
                  value={issue.dueDate ?? ''}
                  onChange={(v) => update.mutate({ dueDate: v || null })}
                  invalid={Boolean(fieldError.dueDate)}
                />
                {fieldError.dueDate && (
                  <p className="text-[13px] text-danger">{fieldError.dueDate}</p>
                )}
              </div>
            </div>

            <TextField
              label="Estimate (hours)"
              inputMode="decimal"
              disabled={!edit}
              value={estimate}
              onChange={(e) => setEstimate(e.target.value)}
              onBlur={saveEstimate}
              placeholder="Not estimated"
              error={fieldError.estimateHours}
              hint={
                issue.estimateHours !== null ? `${formatHours(issue.estimateHours)} h` : undefined
              }
            />

            <dl className="space-y-1 border-t border-divider pt-3 text-xs text-subtle">
              <div>Reporter: {issue.reporter?.name ?? 'Former member'}</div>
              <div>Created {formatDate(issue.createdAt, organization.timezone)}</div>
              <div>Updated {formatDate(issue.updatedAt, organization.timezone)}</div>
            </dl>
          </div>
        </BentoCard>
      </BentoGrid>

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Move {issue.key} to the trash?</AlertDialogTitle>
            <AlertDialogDescription>
              The issue{issue.subtaskCount > 0 ? ' and everything under it' : ''} will disappear
              from every list. It stays in the Trash for 30 days, where it can be restored with its
              number, comments and links.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel asChild>
              <Button variant="ghost">Keep it</Button>
            </AlertDialogCancel>
            <AlertDialogAction asChild>
              <Button
                variant="destructive"
                loading={remove.isPending}
                onClick={() => remove.mutate()}
              >
                Move to trash
              </Button>
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {dialog === 'clone' && (
        <CloneDialog issue={issue} open onOpenChange={(o) => !o && setDialog(null)} />
      )}
      {dialog === 'move' && (
        <MoveDialog issue={issue} open onOpenChange={(o) => !o && setDialog(null)} />
      )}
      {dialog === 'merge' && (
        <MergeDialog issue={issue} open onOpenChange={(o) => !o && setDialog(null)} />
      )}
    </PageContainer>
  );
}
