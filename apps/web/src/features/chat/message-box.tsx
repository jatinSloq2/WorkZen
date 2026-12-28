'use client';

import {
  ATTACHMENT_TYPES,
  type ChatMessageDto,
  type ChatQuoteDto,
  type RichDoc,
} from '@work/shared';
import { Paperclip, Pencil, Reply, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { CommentComposer } from '@/features/collaboration/comment-composer';
import { docToText, trimDoc } from './model';
import { getDraft, saveDraft } from './store';

/** Chat messages hold no images. */
const noImage = () => '';

/**
 * The rich text box at the bottom of a conversation, the same one comments use. It writes new
 * messages and replies, and edits an earlier one; the unsent draft stays while editing.
 */
export function MessageBox({
  draftKey,
  placeholder,
  replyTo,
  editing,
  onCancelReply,
  onCancelEdit,
  onSend,
  onSaveEdit,
  people,
  onSendFile,
  onTyping,
}: {
  draftKey: string;
  placeholder: string;
  replyTo: ChatQuoteDto | null;
  editing: ChatMessageDto | null;
  onCancelReply: () => void;
  onCancelEdit: () => void;
  onSend: (doc: RichDoc) => void;
  onSaveEdit: (message: ChatMessageDto, doc: RichDoc) => Promise<void>;
  /** Who can be named with @. Empty in a direct chat. */
  people: { memberId: string; name: string }[];
  onSendFile: (file: File) => Promise<void>;
  onTyping: () => void;
}) {
  const typedAt = useRef(0);
  const fileInput = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const mentionSource = async (query: string) =>
    people
      .filter((p) => p.name.toLowerCase().includes(query.toLowerCase()))
      .slice(0, 8)
      .map((p) => ({ memberId: p.memberId, label: p.name }));

  async function attach(file: File) {
    setUploading(true);
    try {
      await onSendFile(file);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not send the file');
    } finally {
      setUploading(false);
    }
  }
  // A phone would raise its keyboard as soon as a conversation opens.
  const [desktop, setDesktop] = useState(false);
  useEffect(() => setDesktop(!window.matchMedia('(hover: none)').matches), []);

  const bar = editing
    ? { icon: Pencil, title: 'Editing', text: docToText(editing.body), cancel: 'Cancel editing' }
    : replyTo
      ? {
          icon: Reply,
          title: `Replying to ${replyTo.mine ? 'yourself' : (replyTo.authorName ?? 'Former member')}`,
          text: replyTo.deleted ? 'This message was deleted' : (replyTo.text ?? ''),
          cancel: 'Cancel reply',
        }
      : null;
  const cancel = editing ? onCancelEdit : onCancelReply;

  return (
    <div>
      {bar && (
        <div className="mb-2 flex items-center gap-2 rounded-input border-l-4 border-primary bg-elevated px-2 py-1">
          <bar.icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-semibold">{bar.title}</p>
            <p className="truncate text-xs text-muted-foreground">{bar.text}</p>
          </div>
          <Button variant="ghost" size="icon-sm" aria-label={bar.cancel} onClick={cancel}>
            <X className="size-4" aria-hidden />
          </Button>
        </div>
      )}
      <div className="flex items-start gap-1">
        {!editing && (
          <>
            <input
              ref={fileInput}
              type="file"
              className="sr-only"
              tabIndex={-1}
              aria-hidden
              accept={Object.keys(ATTACHMENT_TYPES).join(',')}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) void attach(file);
              }}
            />
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Send a file"
              loading={uploading}
              onClick={() => fileInput.current?.click()}
            >
              <Paperclip className="size-4" aria-hidden />
            </Button>
          </>
        )}
        <div className="min-w-0 flex-1">
      {editing ? (
        <CommentComposer
          key={editing.id}
          label="Edit message"
          initialContent={editing.body}
          submitLabel="Save"
          autoFocus
          imageUrl={noImage}
          mentionSource={mentionSource}
          onCancel={onCancelEdit}
          onSubmit={async (doc) => {
            const next = trimDoc(doc);
            // Saving it unchanged would only mark it edited.
            if (JSON.stringify(next) === JSON.stringify(editing.body)) onCancelEdit();
            else await onSaveEdit(editing, next);
          }}
        />
      ) : (
        <CommentComposer
          key={`${draftKey}:${desktop}`}
          label="Message"
          placeholder={placeholder}
          initialContent={getDraft(draftKey).doc}
          submitLabel="Send"
          autoFocus={desktop}
          imageUrl={noImage}
          mentionSource={mentionSource}
          onCancel={replyTo ? onCancelReply : undefined}
          onDraft={(doc) => {
            saveDraft(draftKey, { doc });
            // At most one request every few seconds, however fast the typing.
            if (doc && Date.now() - typedAt.current > 3_000) {
              typedAt.current = Date.now();
              onTyping();
            }
          }}
          onSubmit={async (doc) => {
            onSend(trimDoc(doc));
            saveDraft(draftKey, { doc: null });
          }}
        />
      )}
        </div>
      </div>
    </div>
  );
}
