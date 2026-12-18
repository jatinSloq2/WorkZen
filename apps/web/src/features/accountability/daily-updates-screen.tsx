'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  DAILY_UPDATE_TEXT_MAX,
  MAX_DAILY_UPDATE_ISSUES,
  type DailyUpdateDto,
} from '@work/shared';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { PageContainer, PageHeader, SectionHeader } from '@/components/layout/page';
import { EmptyState, LoadingState } from '@/components/layout/states';
import { TextareaField, TextField } from '@/components/text-field';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { DatePicker } from '@/components/ui/date-picker';
import { Label } from '@/components/ui/label';
import { SelectField } from '@/components/ui/select';
import { issuesApi } from '@/features/issues/api';
import { workspacePath } from '@/features/navigation/nav';
import { useOrg } from '@/features/organizations/org-context';
import { formatDateOnly, formatDateTime } from '@/lib/format';
import { accountabilityKey, dailyUpdatesApi } from './api';
import { fieldErrorsOf, messageOf } from './hooks';

type LinkedIssue = { id: string; key: string; title: string };

function Form({ date, existing }: { date: string; existing: DailyUpdateDto | null }) {
  const { organization } = useOrg();
  const orgId = organization.id;
  const queryClient = useQueryClient();
  const [done, setDone] = useState(existing?.done ?? '');
  const [next, setNext] = useState(existing?.next ?? '');
  const [blocked, setBlocked] = useState(existing?.blocked ?? '');
  const [issues, setIssues] = useState<LinkedIssue[]>(
    existing?.issues.map((i) => ({ id: i.id, key: i.key, title: i.title })) ?? [],
  );
  const [ref, setRef] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [linking, setLinking] = useState(false);

  const save = useMutation({
    mutationFn: () =>
      dailyUpdatesApi.save(orgId, {
        done: done.trim() || null,
        next: next.trim() || null,
        blocked: blocked.trim() || null,
        issueIds: issues.map((i) => i.id),
      }),
    onSuccess: () => {
      toast.success(existing ? 'Update saved' : 'Update posted');
      setErrors({});
      void queryClient.invalidateQueries({ queryKey: [...accountabilityKey(orgId), 'daily'] });
    },
    onError: (err) => {
      const f = fieldErrorsOf(err);
      setErrors(Object.keys(f).length > 0 ? f : { form: messageOf(err) });
    },
  });
  async function addIssue() {
    const key = ref.trim();
    if (!key) return;
    setLinking(true);
    try {
      const issue = await issuesApi.get(orgId, key);
      if (issues.some((i) => i.id === issue.id)) {
        setErrors({ link: `${issue.key} is already linked` });
      } else if (issues.length >= MAX_DAILY_UPDATE_ISSUES) {
        setErrors({ link: `Link at most ${MAX_DAILY_UPDATE_ISSUES} issues` });
      } else {
        setIssues([...issues, { id: issue.id, key: issue.key, title: issue.title }]);
        setRef('');
        setErrors({});
      }
    } catch {
      setErrors({ link: `No issue ${key} that you can open` });
    } finally {
      setLinking(false);
    }
  }

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        setErrors({});
        save.mutate();
      }}
    >
      <TextareaField label="What I did" rows={3} maxLength={DAILY_UPDATE_TEXT_MAX} value={done} onChange={(e) => setDone(e.target.value)} error={errors.done} />
      <TextareaField label="What is next" rows={3} maxLength={DAILY_UPDATE_TEXT_MAX} value={next} onChange={(e) => setNext(e.target.value)} error={errors.next} />
      <TextareaField label="What is in my way" rows={3} maxLength={DAILY_UPDATE_TEXT_MAX} value={blocked} onChange={(e) => setBlocked(e.target.value)} error={errors.blocked} />

      <div className="space-y-2">
        <Label htmlFor="du-link">Linked issues</Label>
        {issues.length > 0 && (
          <ul className="flex flex-wrap gap-2">
            {issues.map((i) => (
              <li key={i.id} className="flex items-center gap-1 rounded-button border border-border px-2 py-1 text-[13px]">
                <span className="font-mono font-semibold">{i.key}</span>
                <span className="max-w-48 truncate text-muted-foreground">{i.title}</span>
                <button
                  type="button"
                  className="rounded px-1 text-muted-foreground hover:text-foreground focus-visible:outline focus-visible:outline-2"
                  aria-label={`Unlink ${i.key}`}
                  onClick={() => setIssues(issues.filter((x) => x.id !== i.id))}
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <TextField
              label="Issue key"
              id="du-link"
              placeholder="For example WZ-12"
              value={ref}
              onChange={(e) => setRef(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void addIssue();
                }
              }}
              error={errors.link ?? errors.issueIds}
            />
          </div>
          <Button type="button" variant="secondary" className="mt-[1.65rem]" loading={linking} onClick={() => void addIssue()}>
            Link
          </Button>
        </div>
      </div>

      {errors.form && <p className="text-[13px] text-danger" role="alert">{errors.form}</p>}
      <Button type="submit" loading={save.isPending}>
        {existing ? 'Save update' : 'Post update'}
      </Button>
      <p className="text-xs text-subtle">
        Teammates who can open every linked issue can read this. You can edit it until the end of {formatDateOnly(date)}.
      </p>
    </form>
  );
}

function UpdateCard({ update }: { update: DailyUpdateDto }) {
  const { organization } = useOrg();
  const block = (label: string, text: string | null) =>
    text ? (
      <div>
        <dt className="text-xs font-semibold uppercase tracking-wide text-subtle">{label}</dt>
        <dd className="whitespace-pre-line text-[13px]">{text}</dd>
      </div>
    ) : null;
  return (
    <Card className="space-y-3 p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-semibold">{update.member.name}</h3>
        <time className="text-xs text-subtle" dateTime={update.updatedAt}>
          {formatDateTime(update.updatedAt, organization.timezone)}
        </time>
      </div>
      <dl className="space-y-2">
        {block('Did', update.done)}
        {block('Next', update.next)}
        {block('In the way', update.blocked)}
      </dl>
      {update.issues.length > 0 && (
        <ul className="flex flex-wrap gap-2 text-[13px]">
          {update.issues.map((i) => (
            <li key={i.id}>
              <Link
                href={workspacePath(organization.slug, `/issues/${i.key}`)}
                className="rounded-button border border-border px-2 py-1 hover:bg-hover"
              >
                <span className="font-mono font-semibold">{i.key}</span> {i.title}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export function DailyUpdatesScreen() {
  const { organization, can } = useOrg();
  const orgId = organization.id;
  const [teamId, setTeamId] = useState<string | undefined>();
  const [date, setDate] = useState<string | undefined>();

  const mine = useQuery({
    queryKey: [...accountabilityKey(orgId), 'daily', 'mine'],
    queryFn: () => dailyUpdatesApi.mine(orgId),
    enabled: can('daily_updates.write'),
  });
  const feed = useQuery({
    queryKey: [...accountabilityKey(orgId), 'daily', 'feed', teamId ?? 'first', date ?? 'today'],
    queryFn: () => dailyUpdatesApi.feed(orgId, { teamId, date }),
    enabled: can('daily_updates.view'),
  });

  // Once the feed says which team it chose, keep that team selected.
  useEffect(() => {
    if (feed.data?.team && !teamId) setTeamId(feed.data.team.id);
  }, [feed.data, teamId]);

  return (
    <PageContainer>
      <PageHeader
        title="Daily updates"
        description="A short note on what you did, what is next and what is in your way. One per person per day."
      />

      {can('daily_updates.write') && (
        <section aria-labelledby="du-mine">
          <SectionHeader title={<span id="du-mine">Your update for today</span>} />
          <Card className="mt-2 p-4">
            {mine.isPending ? (
              <LoadingState label="Loading your update" />
            ) : mine.isError ? (
              <Alert variant="error">
                Could not load your update.{' '}
                <button type="button" className="font-semibold underline" onClick={() => mine.refetch()}>
                  Try again
                </button>
              </Alert>
            ) : mine.data.canWrite ? (
              <Form key={mine.data.update?.updatedAt ?? 'new'} date={mine.data.date} existing={mine.data.update} />
            ) : (
              <p className="text-[13px] text-muted-foreground">You cannot post daily updates here.</p>
            )}
          </Card>
        </section>
      )}

      {can('daily_updates.view') && (
        <section aria-labelledby="du-feed" className="space-y-3">
          <SectionHeader title={<span id="du-feed">Team feed</span>} description="Only updates whose linked issues you can open are shown." />
          <div className="flex flex-wrap items-end gap-3">
            {feed.data && feed.data.teams.length > 0 && (
              <div className="space-y-1.5">
                <Label htmlFor="du-team">Team</Label>
                <SelectField
                  id="du-team"
                  className="w-56"
                  value={feed.data.team?.id ?? ''}
                  onValueChange={(v) => setTeamId(v)}
                  options={feed.data.teams.map((t) => ({ value: t.id, label: t.name }))}
                />
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="du-date">Day</Label>
              <DatePicker id="du-date" value={date ?? feed.data?.date ?? ''} onChange={(v) => setDate(v || undefined)} />
            </div>
          </div>
          {feed.isPending ? (
            <LoadingState label="Loading the feed" />
          ) : feed.isError ? (
            <EmptyState
              title="We couldn’t load the feed"
              action={<Button onClick={() => feed.refetch()}>Try again</Button>}
            />
          ) : feed.data.teams.length === 0 ? (
            <Card>
              <EmptyState title="You are not in a team yet" description="Updates are shared within a team." />
            </Card>
          ) : feed.data.updates.length === 0 ? (
            <Card>
              <EmptyState title="No updates for this day" />
            </Card>
          ) : (
            <ul className="grid gap-3 lg:grid-cols-2">
              {feed.data.updates.map((u) => (
                <li key={u.id}>
                  <UpdateCard update={u} />
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </PageContainer>
  );
}
