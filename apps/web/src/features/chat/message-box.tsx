'use client';

import { CHAT_LIMITS, type ChatMessageDto, type ChatQuoteDto } from '@work/shared';
import { Pencil, Reply, SendHorizontal, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { docToText, normalise } from './model';
import { getDraft, saveDraft } from './store';

const MAX_HEIGHT_PX = 160;

/** A phone or tablet, where Enter makes a new line and only the button sends. */
const isTouch = () => window.matchMedia('(hover: none) and (pointer: coarse)').matches;

/**
 * The plain box at the bottom of a conversation. It writes new messages and replies, and edits an
 * earlier one; the unsent draft stays untouched while editing.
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
}: {
  draftKey: string;
  placeholder: string;
  replyTo: ChatQuoteDto | null;
  editing: ChatMessageDto | null;
  onCancelReply: () => void;
  onCancelEdit: () => void;
  onSend: (text: string) => void;
  onSaveEdit: (message: ChatMessageDto, text: string) => Promise<void>;
}) {
  const [draft, setDraft] = useState(() => getDraft(draftKey).text);
  const [edit, setEdit] = useState<{ id: string; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);

  const value = !editing
    ? draft
    : edit?.id === editing.id
      ? edit.text
      : docToText(editing.body);
  const length = normalise(value).length;
  const tooLong = length > CHAT_LIMITS.maxChars;

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight + 2, MAX_HEIGHT_PX)}px`;
  }, [value]);

  // On a desktop the box is ready when a conversation opens. A phone would raise its keyboard.
  useEffect(() => {
    if (!isTouch()) box.current?.focus();
  }, []);

  useEffect(() => {
    if (replyTo || editing) box.current?.focus();
    // Only when a different message is chosen, not on every render of the same one.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [replyTo?.id, editing?.id]);

  function change(text: string) {
    if (editing) setEdit({ id: editing.id, text });
    else {
      setDraft(text);
      saveDraft(draftKey, { text });
    }
  }

  function cancel() {
    if (editing) {
      setEdit(null);
      onCancelEdit();
    } else if (replyTo) onCancelReply();
  }

  async function submit() {
    const text = normalise(value);
    if (!text || tooLong || saving) return;
    if (!editing) {
      onSend(text);
      change('');
      return;
    }
    // Saving it unchanged would mark it edited and drop the formatting of an older message.
    if (text === normalise(docToText(editing.body))) return cancel();
    setSaving(true);
    try {
      await onSaveEdit(editing, text);
      setEdit(null);
    } catch (err) {
      // The text stays in the box.
      toast.error(err instanceof Error ? err.message : 'Could not save the message');
    } finally {
      setSaving(false);
    }
  }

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
      <div className="flex items-end gap-2">
        <Textarea
          ref={box}
          rows={1}
          value={value}
          aria-label={editing ? 'Edit message' : 'Message'}
          aria-invalid={tooLong || undefined}
          placeholder={placeholder}
          // 16px on a phone, or iOS zooms in when the box gets the focus.
          className="min-h-10 flex-1 resize-none text-base md:text-sm"
          onChange={(e) => change(e.target.value)}
          onKeyDown={(e) => {
            // Never while an input method is still putting a word together.
            if (e.nativeEvent.isComposing || e.keyCode === 229) return;
            if (e.key === 'Escape') cancel();
            if (e.key === 'Enter' && !e.shiftKey && !isTouch()) {
              e.preventDefault();
              void submit();
            }
          }}
        />
        <Button
          size="icon"
          aria-label={editing ? 'Save message' : 'Send message'}
          disabled={length === 0 || tooLong}
          loading={saving}
          // Keeps the phone keyboard open.
          onPointerDown={(e) => e.preventDefault()}
          onClick={() => void submit()}
        >
          {!saving && <SendHorizontal className="size-[18px]" aria-hidden />}
        </Button>
      </div>
      {length > CHAT_LIMITS.maxChars - 200 && (
        <p className={`mt-1 text-right text-xs ${tooLong ? 'text-danger' : 'text-subtle'}`}>
          {length} / {CHAT_LIMITS.maxChars}
        </p>
      )}
    </div>
  );
}
