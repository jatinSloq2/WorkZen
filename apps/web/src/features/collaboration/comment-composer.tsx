'use client';

import * as React from 'react';
import type { RichDoc } from '@work/shared';
import { Button } from '@/components/ui/button';
import type { ApiError } from '@/lib/api-client';
import {
  RichTextEditor,
  type MentionOption,
  type RichTextEditorHandle,
} from './rich-text-editor';

/**
 * A rich text box with a submit button. Used for new comments, replies and edits. Ctrl or Cmd +
 * Enter sends, Escape cancels (when there is something to cancel). The box is cleared only after
 * the server accepts the text, so a failed send never loses what was typed.
 */
export function CommentComposer({
  label,
  initialContent,
  placeholder,
  submitLabel,
  autoFocus,
  onSubmit,
  onCancel,
  onDraft,
  mentionSource,
  uploadImage,
  imageUrl,
}: {
  label: string;
  initialContent?: RichDoc | null;
  placeholder?: string;
  submitLabel: string;
  autoFocus?: boolean;
  onSubmit: (doc: RichDoc) => Promise<unknown>;
  onCancel?: () => void;
  /** Told what is being written, so the caller can keep an unsent draft. */
  onDraft?: (doc: RichDoc | null) => void;
  mentionSource?: (query: string) => Promise<MentionOption[]>;
  uploadImage?: (file: File) => Promise<string>;
  imageUrl: (attachmentId: string) => string;
}) {
  const editor = React.useRef<RichTextEditorHandle>(null);
  const doc = React.useRef<RichDoc | null>(initialContent ?? null);
  const [empty, setEmpty] = React.useState(!initialContent);
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<string>();
  const errorId = React.useId();

  async function submit() {
    if (empty || pending || !doc.current) return;
    setPending(true);
    setError(undefined);
    try {
      await onSubmit(doc.current);
      editor.current?.clear();
      doc.current = null;
      setEmpty(true);
    } catch (err) {
      const e = err as ApiError;
      setError(e.fieldErrors?.body?.[0] ?? e.message ?? 'Could not save. Try again.');
    } finally {
      setPending(false);
    }
  }

  return (
    <form
      className="space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <div aria-describedby={error ? errorId : undefined}>
        <RichTextEditor
          ref={editor}
          label={label}
          initialContent={initialContent}
          placeholder={placeholder}
          autoFocus={autoFocus}
          disabled={pending}
          invalid={!!error}
          onChange={(d, isEmpty) => {
            doc.current = d;
            setEmpty(isEmpty);
            onDraft?.(isEmpty ? null : d);
          }}
          onSubmit={() => void submit()}
          onCancel={onCancel}
          mentionSource={mentionSource}
          uploadImage={uploadImage}
          imageUrl={imageUrl}
          onError={setError}
        />
      </div>
      {error && (
        <p id={errorId} role="alert" className="text-[13px] text-danger">
          {error}
        </p>
      )}
      <div className="flex items-center justify-end gap-2">
        <span className="mr-auto hidden text-xs text-subtle sm:inline">Ctrl or ⌘ + Enter to send</span>
        {onCancel && (
          <Button type="button" variant="ghost" size="sm" onClick={onCancel} disabled={pending}>
            Cancel
          </Button>
        )}
        <Button type="submit" size="sm" disabled={empty} loading={pending}>
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}