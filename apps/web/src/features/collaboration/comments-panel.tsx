'use client';

import * as React from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { MessageSquare, Pencil, Reply, Trash2 } from 'lucide-react';
import type { CommentDto, IssueDetailDto, RichDoc } from '@work/shared';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import {
  ConfirmationDialog,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { useOrg } from '@/features/organizations/org-context';
import { ApiError } from '@/lib/api-client';
import { formatDateTime } from '@/lib/format';
import { toast } from 'sonner';
import { attachmentContentUrl, collaborationApi } from './api';
import { CommentComposer } from './comment-composer';
import { collabKey, useCollabRefresh, useComments } from './hooks';
import { ReactionBar } from './reactions-bar';
import { RichTextView } from './rich-text-view';

/** What the editor needs from the issue: who can be mentioned, where pictures come from, uploads. */
export function useEditorServices(issue: IssueDetailDto) {
  const { organization } = useOrg();
  const refresh = useCollabRefresh(organization.id, issue.id);
  return React.useMemo(
    () => ({
      imageUrl: (id: string) => attachmentContentUrl(organization.id, issue.id, id),
      mentionSource: async (q: string) =>
        (await collaborationApi.comments.mentionable(organization.id, issue.id, q)).people.map((p) => ({
          memberId: p.memberId,
          label: p.name,
        })),
      uploadImage: async (file: File) => {
        const attachment = await collaborationApi.attachments.upload(organization.id, issue.id, file);
        refresh();
        return attachment.id;
      },
    }),
    // `refresh` is rebuilt every render but only calls the (stable) query client.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [organization.id, issue.id],
  );
}

function HistoryDialog({
  open,
  onOpenChange,
  issueId,
  commentId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  issueId: string;
  commentId: string;
}) {
  const { organization } = useOrg();
  const query = useQuery({
    queryKey: [...collabKey(organization.id, issueId), 'history', commentId],
    queryFn: async () => (await collaborationApi.comments.history(organization.id, issueId, commentId)).versions,
    enabled: open,
  });
  const imageUrl = (id: string) => attachmentContentUrl(organization.id, issueId, id);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Edit history</DialogTitle>
          <DialogDescription>Every version of this comment, oldest first.</DialogDescription>
        </DialogHeader>
        {query.isPending ? (
          <div className="space-y-3" role="status" aria-label="Loading history">
            <Skeleton className="h-16" />
            <Skeleton className="h-16" />
          </div>
        ) : query.isError ? (
          <div role="alert" className="space-y-2 text-[13px]">
            <p>Could not load the history.</p>
            <Button size="sm" variant="secondary" onClick={() => void query.refetch()}>
              Try again
            </Button>
          </div>
        ) : (
          <ol className="space-y-3">
            {query.data.map((v) => (
              <li key={v.version} className="rounded-input border border-border p-3">
                <p className="mb-1 text-xs text-muted-foreground">
                  Version {v.version}
                  {v.current ? ' (current)' : ''} · {v.editor?.name ?? 'Removed member'} ·{' '}
                  <time dateTime={v.at}>{formatDateTime(v.at, organization.timezone)}</time>
                </p>
                <RichTextView doc={v.body} imageUrl={imageUrl} />
              </li>
            ))}
          </ol>
        )}
      </DialogContent>
    </Dialog>
  );
}

function CommentItem({
  issue,
  comment,
  onReply,
  replying,
  closeReply,
}: {
  issue: IssueDetailDto;
  comment: CommentDto;
  onReply?: () => void;
  replying?: boolean;
  closeReply?: () => void;
}) {
  const { organization, can } = useOrg();
  const refresh = useCollabRefresh(organization.id, issue.id);
  const services = useEditorServices(issue);
  const [editing, setEditing] = React.useState(false);
  const [historyOpen, setHistoryOpen] = React.useState(false);
  const [deleteOpen, setDeleteOpen] = React.useState(false);
  const author = comment.author?.name ?? 'Removed member';

  const react = useMutation({
    mutationFn: ({ emoji, on }: { emoji: string; on: boolean }) =>
      collaborationApi.reactions.set(organization.id, issue.id, comment.id, emoji, on),
    onSuccess: refresh,
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not update the reaction'),
  });

  if (comment.deleted) {
    return (
      <p className="rounded-input border border-dashed border-border px-3 py-2 text-[13px] italic text-muted-foreground">
        This comment was deleted.
      </p>
    );
  }

  return (
    <article aria-label={`Comment by ${author}`} className="flex gap-3">
      <Avatar name={author} />
      <div className="min-w-0 flex-1 space-y-1.5">
        <header className="flex flex-wrap items-baseline gap-x-2 text-[13px]">
          <span className="font-semibold">{author}</span>
          <time dateTime={comment.createdAt} className="text-xs text-muted-foreground">
            {formatDateTime(comment.createdAt, organization.timezone)}
          </time>
          {comment.copiedFrom && (
            <span className="text-xs text-muted-foreground">· from {comment.copiedFrom}</span>
          )}
          {comment.edited && (
            <button
              type="button"
              onClick={() => setHistoryOpen(true)}
              className="text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground"
            >
              edited
            </button>
          )}
        </header>

        {editing ? (
          <CommentComposer
            label="Edit comment"
            initialContent={comment.body}
            submitLabel="Save"
            autoFocus
            onCancel={() => setEditing(false)}
            onSubmit={async (body: RichDoc) => {
              await collaborationApi.comments.update(organization.id, issue.id, comment.id, body);
              refresh();
              setEditing(false);
            }}
            {...services}
          />
        ) : (
          <RichTextView doc={comment.body} imageUrl={services.imageUrl} />
        )}

        {!editing && (
          <div className="flex flex-wrap items-center gap-1">
            <ReactionBar
              name="this comment"
              reactions={comment.reactions}
              pending={react.isPending}
              onToggle={can('reactions.create') ? (emoji, on) => react.mutate({ emoji, on }) : undefined}
            />
            {comment.access.canReply && onReply && (
              <Button type="button" variant="ghost" size="sm" onClick={onReply}>
                <Reply className="size-4" aria-hidden /> Reply
              </Button>
            )}
            {comment.access.canEdit && (
              <Button type="button" variant="ghost" size="sm" onClick={() => setEditing(true)}>
                <Pencil className="size-4" aria-hidden /> Edit
              </Button>
            )}
            {comment.access.canDelete && (
              <Button type="button" variant="destructive-ghost" size="sm" onClick={() => setDeleteOpen(true)}>
                <Trash2 className="size-4" aria-hidden /> Delete
              </Button>
            )}
          </div>
        )}

        {replying && closeReply && (
          <div className="pt-2">
            <CommentComposer
              label={`Reply to ${author}`}
              placeholder="Write a reply…"
              submitLabel="Reply"
              autoFocus
              onCancel={closeReply}
              onSubmit={async (body) => {
                await collaborationApi.comments.create(organization.id, issue.id, {
                  body,
                  parentId: comment.id,
                });
                refresh();
                closeReply();
              }}
              {...services}
            />
          </div>
        )}
      </div>

      <HistoryDialog
        open={historyOpen}
        onOpenChange={setHistoryOpen}
        issueId={issue.id}
        commentId={comment.id}
      />
      <ConfirmationDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title="Delete this comment?"
        description="The words are removed for everyone. If people replied, the replies stay under a note that this comment was deleted."
        confirmLabel="Delete comment"
        onConfirm={async () => {
          await collaborationApi.comments.remove(organization.id, issue.id, comment.id);
          refresh();
        }}
      />
    </article>
  );
}

function Thread({ issue, comment }: { issue: IssueDetailDto; comment: CommentDto }) {
  const [replying, setReplying] = React.useState(false);
  return (
    <li className="space-y-3">
      <CommentItem
        issue={issue}
        comment={comment}
        onReply={() => setReplying(true)}
        replying={replying}
        closeReply={() => setReplying(false)}
      />
      {comment.replies.length > 0 && (
        <ul className="ml-11 space-y-3 border-l border-divider pl-4" aria-label="Replies">
          {comment.replies.map((r) => (
            <li key={r.id}>
              <CommentItem issue={issue} comment={r} />
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

/** The comments of an issue: a box for a new one, then the threads, oldest first. */
export function CommentsSection({ issue }: { issue: IssueDetailDto }) {
  const { organization, can } = useOrg();
  const refresh = useCollabRefresh(organization.id, issue.id);
  const services = useEditorServices(issue);
  const query = useComments(organization.id, issue.id);
  const canWrite = can('comments.create') && !issue.mergedInto;

  const threads = query.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <div className="space-y-5">
      {query.isPending ? (
        <div className="space-y-4" role="status" aria-label="Loading comments">
          {[0, 1].map((n) => (
            <div key={n} className="flex gap-3">
              <Skeleton className="size-8 rounded-full" />
              <Skeleton className="h-16 flex-1" />
            </div>
          ))}
        </div>
      ) : query.isError ? (
        <div role="alert" className="space-y-2 rounded-input border border-danger/50 bg-danger/10 p-3 text-[13px]">
          <p>Could not load the comments.</p>
          <Button size="sm" variant="secondary" onClick={() => void query.refetch()}>
            Try again
          </Button>
        </div>
      ) : threads.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-input border border-dashed border-border px-4 py-8 text-center">
          <MessageSquare className="size-6 text-muted-foreground" aria-hidden />
          <p className="text-[13px] font-semibold">No comments yet</p>
          <p className="max-w-sm text-[13px] text-muted-foreground">
            {canWrite
              ? 'Start the conversation. Use @ to mention a teammate.'
              : 'Nothing has been said on this issue.'}
          </p>
        </div>
      ) : (
        <ul className="space-y-5" aria-label="Comments">
          {threads.map((c) => (
            <Thread key={c.id} issue={issue} comment={c} />
          ))}
        </ul>
      )}

      {query.hasNextPage && (
        <Button
          variant="secondary"
          size="sm"
          loading={query.isFetchingNextPage}
          onClick={() => void query.fetchNextPage()}
        >
          Show more comments
        </Button>
      )}

      {canWrite ? (
        <div className="border-t border-divider pt-4">
          <CommentComposer
            label="New comment"
            placeholder="Write a comment… use @ to mention someone"
            submitLabel="Comment"
            onSubmit={async (body) => {
              await collaborationApi.comments.create(organization.id, issue.id, { body });
              refresh();
            }}
            {...services}
          />
        </div>
      ) : (
        <p className="border-t border-divider pt-4 text-[13px] text-muted-foreground">
          {issue.mergedInto
            ? `This issue was merged into ${issue.mergedInto.key}, so it is read-only.`
            : 'You can read comments but not write them.'}
        </p>
      )}
    </div>
  );
}
