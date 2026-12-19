'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  canOwnProject,
  can,
  ROLE_LABELS,
  type MemberDto,
  type OffboardInput,
  type OffboardingPreviewDto,
} from '@work/shared';
import { useMemo, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { EmptyState, LoadingState } from '@/components/layout/states';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { SelectField, type SelectOption } from '@/components/ui/select';
import { overviewKey } from '@/features/organizations/hooks';
import { useOrg } from '@/features/organizations/org-context';
import { membersApi } from './api';

const NOT_CHOSEN = '';
const UNASSIGN = '__unassign__';
const PROJECT_MANAGER = 'project_manager';
const SAME = '__same__';

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * Phase 13B. Offboarding in two steps: choose what happens to the person's work, then read a
 * summary and confirm. Nothing changes until the confirm button; the server does it all in one
 * transaction, so a failure leaves everything as it was.
 */
export function OffboardDialog({
  member,
  open,
  onOpenChange,
}: {
  member: MemberDto | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { organization } = useOrg();
  const queryClient = useQueryClient();
  const memberId = member?.id ?? '';

  const preview = useQuery({
    queryKey: ['offboarding', organization.id, memberId],
    queryFn: () => membersApi.offboardingPreview(organization.id, memberId),
    enabled: open && memberId !== '',
    gcTime: 0,
  });
  const people = useQuery({
    queryKey: ['members', organization.id, 'offboarding-pickers'],
    queryFn: () => membersApi.list(organization.id, { page: 1, pageSize: 100, sort: 'name' }),
    enabled: open,
    staleTime: 30_000,
  });

  const [step, setStep] = useState<'choose' | 'confirm'>('choose');
  const [allIssues, setAllIssues] = useState(NOT_CHOSEN);
  const [perProject, setPerProject] = useState<Record<string, string>>({});
  const [reviewTo, setReviewTo] = useState(NOT_CHOSEN);
  const [runners, setRunners] = useState<Record<string, string>>({});

  function close(next: boolean) {
    if (!next) {
      setStep('choose');
      setAllIssues(NOT_CHOSEN);
      setPerProject({});
      setReviewTo(NOT_CHOSEN);
      setRunners({});
      offboard.reset();
    }
    onOpenChange(next);
  }

  const others = useMemo(
    () => (people.data?.items ?? []).filter((m) => m.id !== memberId),
    [people.data, memberId],
  );
  const personOptions = (filter?: (m: MemberDto) => boolean): SelectOption[] =>
    others.filter((m) => !filter || filter(m)).map((m) => ({ value: m.id, label: `${m.name} (${ROLE_LABELS[m.role]})` }));

  const p = preview.data;
  const issueProjects = p?.issues.projects ?? [];
  const choiceFor = (projectId: string) => {
    const own = perProject[projectId];
    return own && own !== SAME ? own : allIssues;
  };
  const needsIssueChoice = issueProjects.some((x) => choiceFor(x.project.id) === NOT_CHOSEN);
  const needsReviewChoice = (p?.reviews.total ?? 0) > 0 && reviewTo === NOT_CHOSEN;
  const needsRunner = (p?.projects ?? []).some((x) => !runners[x.id]);
  const ready = Boolean(p) && !needsIssueChoice && !needsReviewChoice && !needsRunner && !(p?.blockedBy ?? []).some((b) => b.includes('open issues'));

  const toTarget = (v: string) => (v === UNASSIGN ? null : v);
  const input: OffboardInput = {
    issues: {
      ...(allIssues !== NOT_CHOSEN ? { default: toTarget(allIssues) } : {}),
      perProject: issueProjects
        .filter((x) => perProject[x.project.id] && perProject[x.project.id] !== SAME)
        .map((x) => ({ projectId: x.project.id, assigneeId: toTarget(perProject[x.project.id]!) })),
    },
    ...(reviewTo !== NOT_CHOSEN ? { reviews: { to: reviewTo } } : {}),
    projects: (p?.projects ?? []).map((x) => ({ projectId: x.id, newRunnerId: runners[x.id]! })),
  };

  const offboard = useMutation({
    mutationFn: () => membersApi.offboard(organization.id, memberId, input),
    onSuccess: (result) => {
      toast.success(`${result.name} was offboarded`);
      void queryClient.invalidateQueries({ queryKey: ['members', organization.id] });
      void queryClient.invalidateQueries({ queryKey: overviewKey(organization.id) });
      close(false);
    },
  });

  const nameOf = (id: string) => others.find((m) => m.id === id)?.name ?? 'someone';
  const targetLabel = (v: string) =>
    v === UNASSIGN ? 'left unassigned' : v === PROJECT_MANAGER ? 'the project manager' : nameOf(v);

  return (
    <Dialog open={open} onOpenChange={(next) => !offboard.isPending && close(next)}>
      <DialogContent className="max-w-2xl" aria-busy={offboard.isPending}>
        <DialogHeader>
          <DialogTitle>Offboard {member?.name}</DialogTitle>
          <DialogDescription>
            Hand over their work, then remove them from the workspace. Their comments, work logs
            and history stay. Their account stays too, and they keep any other workspace.
          </DialogDescription>
        </DialogHeader>

        {preview.isPending && <LoadingState label="Checking what they hold" />}
        {preview.isError && (
          <EmptyState
            title="We couldn’t check what they hold"
            description={preview.error instanceof Error ? preview.error.message : undefined}
            action={<Button onClick={() => preview.refetch()}>Try again</Button>}
          />
        )}

        {p && step === 'choose' && (
          <div className="mt-4 space-y-5">
            {p.blockedBy.length > 0 && (
              <Alert variant="warning">
                {p.blockedBy.map((b) => (
                  <p key={b}>{b}.</p>
                ))}
              </Alert>
            )}
            {isEmpty(p) && (
              <EmptyState
                title="Nothing to hand over"
                description="They hold no open work, so they can be removed straight away."
              />
            )}

            {p.projects.length > 0 && (
              <Section title="Projects they run" hint="Each needs a new owner or manager before they can be removed.">
                {p.projects.map((x) => (
                  <Row key={x.id} label={`${x.key} · ${x.name}`} sub={x.roles.join(' and ')} htmlFor={`runner-${x.id}`}>
                    <SelectField
                      id={`runner-${x.id}`}
                      value={runners[x.id] ?? NOT_CHOSEN}
                      onValueChange={(v) => setRunners({ ...runners, [x.id]: v })}
                      placeholder="Choose a new runner"
                      options={personOptions((m) => canOwnProject(m.role))}
                    />
                  </Row>
                ))}
              </Section>
            )}

            {p.issues.total > 0 && (
              <Section
                title={`Open issues (${p.issues.total})`}
                hint="Status never changes. The new person gets a notification for each."
              >
                {issueProjects.length > 0 && (
                  <Row label="Everything else goes to" htmlFor="issues-all">
                    <SelectField
                      id="issues-all"
                      value={allIssues}
                      onValueChange={setAllIssues}
                      placeholder="Choose a person"
                      options={[{ value: UNASSIGN, label: 'Leave unassigned' }, ...personOptions()]}
                    />
                  </Row>
                )}
                {issueProjects.map((x) => (
                  <Row
                    key={x.project.id}
                    label={`${x.project.key} · ${x.project.name}`}
                    sub={plural(x.count, 'open issue')}
                    htmlFor={`issues-${x.project.id}`}
                  >
                    <SelectField
                      id={`issues-${x.project.id}`}
                      value={perProject[x.project.id] ?? SAME}
                      onValueChange={(v) => setPerProject({ ...perProject, [x.project.id]: v })}
                      options={[
                        { value: SAME, label: 'Same as the rest' },
                        { value: UNASSIGN, label: 'Leave unassigned' },
                        ...personOptions(),
                      ]}
                    />
                  </Row>
                ))}
                {p.issues.hidden > 0 && (
                  <p className="text-[13px] text-muted-foreground">
                    {plural(p.issues.hidden, 'more issue')} in private projects you cannot open. They are counted but not shown.
                  </p>
                )}
                {p.issues.archived > 0 && (
                  <p className="text-[13px] text-muted-foreground">
                    {plural(p.issues.archived, 'issue')} in archived projects will be left unassigned.
                  </p>
                )}
                <p className="text-[13px] text-muted-foreground">
                  The new person must be able to open the project, or the server refuses.
                </p>
              </Section>
            )}

            {p.reviews.total > 0 && (
              <Section title={`Reviews waiting on them (${p.reviews.total})`} hint="The new reviewer is asked again, and the history shows who asked.">
                <Row label="Hand reviews to" htmlFor="reviews-to">
                  <SelectField
                    id="reviews-to"
                    value={reviewTo}
                    onValueChange={setReviewTo}
                    placeholder="Choose a reviewer"
                    options={[
                      { value: PROJECT_MANAGER, label: 'The project manager' },
                      ...personOptions((m) => can(m.role, 'work.approve')),
                    ]}
                  />
                </Row>
              </Section>
            )}

            <Section title="Also happens automatically">
              <ul className="list-disc space-y-1 pl-5 text-[13px]">
                {p.blockers.total > 0 && (
                  <li>{plural(p.blockers.total, 'blocker')} they raised stay open, with their name replaced by “Former member”.</li>
                )}
                <li>
                  {p.timer
                    ? `Their running timer on ${p.timer.issueKey} stops and its work log is flagged “needs review”.`
                    : 'They have no running timer.'}
                </li>
                <li>
                  {p.timeOff.requested > 0
                    ? `${plural(p.timeOff.requested, 'pending time off request')} they made will be cancelled.`
                    : 'No pending time off requests of theirs.'}
                  {p.timeOff.toDecide > 0 && ` ${plural(p.timeOff.toDecide, 'request')} they would decide go to the remaining approvers.`}
                </li>
                <li>
                  {p.teams.length > 0
                    ? `They leave ${p.teams.map((t) => t.name).join(', ')}.`
                    : 'They are on no teams.'}
                </li>
                <li>
                  {p.sessions.otherWorkspaces > 0
                    ? 'They belong to another workspace, so they stay signed in there.'
                    : `They are signed out everywhere (${plural(p.sessions.active, 'active session')}).`}
                </li>
              </ul>
            </Section>
          </div>
        )}

        {p && step === 'confirm' && (
          <div className="mt-4 space-y-4" aria-live="polite">
            <Alert variant="warning">
              <p className="font-semibold">This removes {p.member.name} from {organization.name} at once.</p>
              <p>It cannot be undone, but you can invite them again later.</p>
            </Alert>
            <ul className="list-disc space-y-1 pl-5 text-[13px]">
              {p.projects.map((x) => (
                <li key={x.id}>
                  {x.key} gets {nameOf(runners[x.id]!)} as its new {x.roles.join(' and ')}.
                </li>
              ))}
              {issueProjects.map((x) => (
                <li key={x.project.id}>
                  {plural(x.count, 'issue')} in {x.project.key}: {targetLabel(choiceFor(x.project.id))}.
                </li>
              ))}
              {p.reviews.total > 0 && <li>{plural(p.reviews.total, 'review')}: handed to {targetLabel(reviewTo)}.</li>}
              {p.timer && <li>Timer on {p.timer.issueKey} stops; the log needs review.</li>}
              {p.timeOff.requested > 0 && <li>{plural(p.timeOff.requested, 'time off request')} cancelled.</li>}
              {p.teams.length > 0 && <li>Leaves {plural(p.teams.length, 'team')}.</li>}
              <li>Comments, work logs, reviews and history stay.</li>
            </ul>
            {offboard.isError && (
              <Alert variant="error">
                {offboard.error instanceof Error ? offboard.error.message : 'Something went wrong. Nothing was changed.'}
              </Alert>
            )}
          </div>
        )}

        <DialogFooter className="mt-6">
          {step === 'confirm' ? (
            <>
              <Button variant="ghost" disabled={offboard.isPending} onClick={() => setStep('choose')}>
                Back
              </Button>
              <Button variant="destructive" loading={offboard.isPending} onClick={() => offboard.mutate()}>
                Offboard {member?.name}
              </Button>
            </>
          ) : (
            <>
              <Button variant="ghost" onClick={() => close(false)}>
                Cancel
              </Button>
              <Button disabled={!ready} onClick={() => setStep('confirm')}>
                Review summary
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function isEmpty(p: OffboardingPreviewDto) {
  return (
    p.issues.total === 0 &&
    p.reviews.total === 0 &&
    p.projects.length === 0 &&
    p.blockers.total === 0 &&
    !p.timer &&
    p.timeOff.requested === 0 &&
    p.teams.length === 0
  );
}

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <div>
        <h3 className="text-sm font-bold">{title}</h3>
        {hint && <p className="text-[13px] text-muted-foreground">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

function Row({
  label,
  sub,
  htmlFor,
  children,
}: {
  label: string;
  sub?: string;
  htmlFor: string;
  children: ReactNode;
}) {
  return (
    <div className="grid items-center gap-2 sm:grid-cols-[1fr_minmax(0,16rem)]">
      <Label htmlFor={htmlFor}>
        {label}
        {sub && <span className="ml-2 font-normal text-muted-foreground">{sub}</span>}
      </Label>
      {children}
    </div>
  );
}
