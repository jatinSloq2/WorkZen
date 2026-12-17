'use client';

import * as React from 'react';
import { useMutation } from '@tanstack/react-query';
import { Bell, BellOff } from 'lucide-react';
import { toast } from 'sonner';
import type { IssueDetailDto } from '@work/shared';
import { BentoCard } from '@/components/layout/bento';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useOrg } from '@/features/organizations/org-context';
import { ApiError } from '@/lib/api-client';
import { collaborationApi } from './api';
import { AttachmentsSection } from './attachments-panel';
import { CommentsSection } from './comments-panel';
import { useAttachments, useCollabRefresh, useComments, useIssueReactions, useSubscription } from './hooks';
import { ReactionBar } from './reactions-bar';
import { TimelineSection } from './timeline-panel';

function FollowButton({ issue }: { issue: IssueDetailDto }) {
  const { organization } = useOrg();
  const refresh = useCollabRefresh(organization.id, issue.id);
  const query = useSubscription(organization.id, issue.id);
  const toggle = useMutation({
    mutationFn: (on: boolean) => collaborationApi.subscription.set(organization.id, issue.id, on),
    onSuccess: refresh,
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not change following'),
  });
  const s = query.data;
  if (!s) return null;
  const following = s.subscribed || s.implicit;
  return (
    <Button
      type="button"
      variant="secondary"
      size="sm"
      aria-pressed={following}
      loading={toggle.isPending}
      // Assignee, reporter and reviewer follow because of their part in the issue.
      disabled={s.implicit}
      title={s.implicit ? 'You follow this issue because you are the assignee, reporter or reviewer' : undefined}
      onClick={() => toggle.mutate(!s.subscribed)}
    >
      {following ? <Bell className="size-4" aria-hidden /> : <BellOff className="size-4" aria-hidden />}
      {following ? 'Following' : 'Follow'}
      <span className="sr-only">{`, ${s.count} ${s.count === 1 ? 'person follows' : 'people follow'} this issue`}</span>
    </Button>
  );
}

function IssueReactions({ issue }: { issue: IssueDetailDto }) {
  const { organization, can } = useOrg();
  const refresh = useCollabRefresh(organization.id, issue.id);
  const query = useIssueReactions(organization.id, issue.id);
  const react = useMutation({
    mutationFn: ({ emoji, on }: { emoji: string; on: boolean }) =>
      collaborationApi.reactions.set(organization.id, issue.id, null, emoji, on),
    onSuccess: refresh,
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not update the reaction'),
  });
  if (!query.data) return null;
  return (
    <ReactionBar
      name="this issue"
      reactions={query.data}
      pending={react.isPending}
      onToggle={can('reactions.create') && !issue.mergedInto ? (emoji, on) => react.mutate({ emoji, on }) : undefined}
    />
  );
}

/** Comments, activity and files for one issue, with following and reactions in the header. */
export function DiscussionPanel({ issue }: { issue: IssueDetailDto }) {
  const { organization } = useOrg();
  const [tab, setTab] = React.useState('comments');
  const [seenActivity, setSeenActivity] = React.useState(false);
  const comments = useComments(organization.id, issue.id);
  const files = useAttachments(organization.id, issue.id);
  const commentCount = comments.data?.pages[0]?.total;

  return (
    <BentoCard
      span={12}
      title="Discussion"
      action={<FollowButton issue={issue} />}
    >
      <div className="mb-4">
        <IssueReactions issue={issue} />
      </div>
      <Tabs
        value={tab}
        onValueChange={(v) => {
          setTab(v);
          if (v === 'activity') setSeenActivity(true);
        }}
      >
        <TabsList aria-label="Discussion sections">
          <TabsTrigger value="comments">
            Comments{commentCount !== undefined ? ` (${commentCount})` : ''}
          </TabsTrigger>
          <TabsTrigger value="activity">Activity</TabsTrigger>
          <TabsTrigger value="files">Files{files.data ? ` (${files.data.length})` : ''}</TabsTrigger>
        </TabsList>
        <TabsContent value="comments" className="pt-4">
          <CommentsSection issue={issue} />
        </TabsContent>
        <TabsContent value="activity" className="pt-4">
          <TimelineSection issue={issue} active={seenActivity || tab === 'activity'} />
        </TabsContent>
        <TabsContent value="files" className="pt-4">
          <AttachmentsSection issue={issue} />
        </TabsContent>
      </Tabs>
    </BentoCard>
  );
}
