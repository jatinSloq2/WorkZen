'use client';

import { MessageSquare } from 'lucide-react';
import { useState } from 'react';
import type { IssueDetailDto, TimelineEntryDto } from '@work/shared';
import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { SelectField } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { useOrg } from '@/features/organizations/org-context';
import { formatDateTime } from '@/lib/format';
import { attachmentContentUrl } from './api';
import { useTimeline } from './hooks';
import { RichTextView } from './rich-text-view';

/** What the "Show" control offers. Each choice is one or more kinds the server can filter by. */
export const TIMELINE_FILTERS: { value: string; label: string; kinds: string[] }[] = [
  { value: '', label: 'All activity', kinds: [] },
  { value: 'comment', label: 'Comments', kinds: ['comment'] },
  { value: 'status', label: 'Status changes', kinds: ['status'] },
  { value: 'review', label: 'Reviews', kinds: ['review'] },
  { value: 'blocker', label: 'Blockers', kinds: ['blocker'] },
  { value: 'changes', label: 'Field changes and other', kinds: ['field', 'activity'] },
];

/** A review or blocker entry carries a text label, so it is never told apart by an icon alone. */
const KIND_LABEL: Partial<Record<TimelineEntryDto['kind'], string>> = {
  review: 'Review',
  blocker: 'Blocker',
};
const NOTE_LABEL: Record<NonNullable<TimelineEntryDto['decision']>, string> = {
  requested: 'Comment',
  approved: 'Comment',
  changes_requested: 'Comment',
  raised: 'Reason',
  resolved: 'Note',
};

function Entry({ entry, issueId, orgId, tz }: { entry: TimelineEntryDto; issueId: string; orgId: string; tz: string }) {
  const actor = entry.actor?.name ?? 'Someone';
  const when = (
    <time dateTime={entry.at} className="text-xs text-muted-foreground">
      {formatDateTime(entry.at, tz)}
    </time>
  );
  if (entry.comment) {
    const c = entry.comment;
    return (
      <li className="flex gap-3">
        <Avatar name={actor} size="sm" />
        <div className="min-w-0 flex-1 space-y-1">
          <p className="flex flex-wrap items-center gap-x-2 text-[13px]">
            <MessageSquare className="size-3.5 text-muted-foreground" aria-hidden />
            <span className="font-semibold">{actor}</span>
            <span className="text-muted-foreground">{c.parentId ? 'replied' : 'commented'}</span>
            {when}
          </p>
          <div className="rounded-input border border-border bg-elevated px-3 py-1">
            <RichTextView doc={c.body} imageUrl={(id) => attachmentContentUrl(orgId, issueId, id)} />
          </div>
        </div>
      </li>
    );
  }
  return (
    <li className="flex gap-3">
      <Avatar name={actor} size="sm" />
      <div className="min-w-0 flex-1 space-y-0.5 pt-0.5 text-[13px]">
        <p>
          {KIND_LABEL[entry.kind] && (
            <Badge tone={entry.kind === 'blocker' ? 'danger' : 'accent'} className="mr-1.5">
              {KIND_LABEL[entry.kind]}
            </Badge>
          )}
          <span className="font-semibold">{actor}</span> {entry.summary} {when}
        </p>
        {entry.reason && <p className="text-muted-foreground">Reason: {entry.reason}</p>}
        {entry.note && (
          <p className="whitespace-pre-wrap text-muted-foreground">
            {entry.decision ? NOTE_LABEL[entry.decision] : 'Note'}: {entry.note}
          </p>
        )}
      </div>
    </li>
  );
}

/** Comments, status changes, field changes and other activity on the issue, newest first. */
export function TimelineSection({ issue, active }: { issue: IssueDetailDto; active: boolean }) {
  const { organization } = useOrg();
  // Loaded when the tab is first opened.
  const [filter, setFilter] = useState('');
  const kinds = TIMELINE_FILTERS.find((f) => f.value === filter)?.kinds ?? [];
  const query = useTimeline(organization.id, issue.id, active, kinds);
  const entries = query.data?.pages.flatMap((p) => p.items) ?? [];
  const filterControl = (
    <SelectField
      aria-label="Show"
      value={filter}
      onValueChange={setFilter}
      className="w-full sm:w-56"
      options={TIMELINE_FILTERS.map((f) => ({ value: f.value, label: f.label }))}
    />
  );

  if (query.isPending) {
    return (
      <div className="space-y-3">
        {filterControl}
        <div className="space-y-3" role="status" aria-label="Loading activity">
          {[0, 1, 2].map((n) => (
            <Skeleton key={n} className="h-8" />
          ))}
        </div>
      </div>
    );
  }
  if (query.isError) {
    return (
      <div className="space-y-3">
        {filterControl}
        <div role="alert" className="space-y-2 rounded-input border border-danger/50 bg-danger/10 p-3 text-[13px]">
          <p>Could not load the activity.</p>
          <Button size="sm" variant="secondary" onClick={() => void query.refetch()}>
            Try again
          </Button>
        </div>
      </div>
    );
  }
  if (entries.length === 0) {
    return (
      <div className="space-y-3">
        {filterControl}
        <p className="py-6 text-center text-[13px] text-muted-foreground">
          {filter ? 'Nothing of this kind has happened yet.' : 'Nothing has happened yet.'}
        </p>
      </div>
    );
  }
  return (
    <div className="space-y-4">
      {filterControl}
      <ol className="space-y-3" aria-label="Activity, newest first">
        {entries.map((e) => (
          <Entry key={e.id} entry={e} issueId={issue.id} orgId={organization.id} tz={organization.timezone} />
        ))}
      </ol>
      {query.hasNextPage && (
        <Button variant="secondary" size="sm" loading={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>
          Show older activity
        </Button>
      )}
    </div>
  );
}
