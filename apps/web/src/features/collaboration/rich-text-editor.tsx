'use client';

import * as React from 'react';
import { Extension, Node, mergeAttributes } from '@tiptap/core';
import Link from '@tiptap/extension-link';
import Mention, { type MentionOptions } from '@tiptap/extension-mention';
import Placeholder from '@tiptap/extension-placeholder';
import { EditorContent, useEditor, type Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import type { SuggestionProps } from '@tiptap/suggestion';
import {
  Bold,
  Code,
  Heading1,
  Heading2,
  Heading3,
  ImagePlus,
  Italic,
  Link2,
  List,
  ListOrdered,
  Quote,
  Strikethrough,
  Terminal,
} from 'lucide-react';
import { EMPTY_DOC, safeHref, type RichDoc } from '@work/shared';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { richContentClasses } from './rich-text-view';

/**
 * A person in the mention list, and also the attributes of the mention node that picking them
 * inserts (the server reads `memberId` and `label`). Using one type for both is what lines up the
 * suggestion's items with its command.
 */
export type MentionOption = { memberId: string; label: string };

export type RichTextEditorHandle = {
  clear: () => void;
  focus: () => void;
};

type Props = {
  /** Names the field for screen readers. */
  label: string;
  initialContent?: RichDoc | null;
  placeholder?: string;
  autoFocus?: boolean;
  disabled?: boolean;
  invalid?: boolean;
  /** Called on every change with the document and whether it is empty. */
  onChange?: (doc: RichDoc, isEmpty: boolean) => void;
  /** Ctrl or Cmd + Enter. */
  onSubmit?: () => void;
  /** Escape, when no mention list is open. */
  onCancel?: () => void;
  /** People who can be mentioned. Without it, typing @ does nothing special. */
  mentionSource?: (query: string) => Promise<MentionOption[]>;
  /** Uploads a pasted, dropped or chosen image and returns its attachment id. */
  uploadImage?: (file: File) => Promise<string>;
  /** Where an attachment image is loaded from. */
  imageUrl: (attachmentId: string) => string;
  onError?: (message: string) => void;
};

/** An image is always an attachment of the issue, never a URL, so the node holds only its id. */
const AttachmentImage = Node.create<{ urlFor: (id: string) => string }>({
  name: 'image',
  group: 'inline',
  inline: true,
  atom: true,
  draggable: true,
  addOptions() {
    return { urlFor: (id: string) => id };
  },
  addAttributes() {
    return {
      attachmentId: { default: null, rendered: false },
      alt: { default: '', rendered: false },
    };
  },
  parseHTML() {
    return [{ tag: 'img[data-attachment-id]' }];
  },
  renderHTML({ node }) {
    return [
      'img',
      mergeAttributes({
        src: this.options.urlFor(String(node.attrs.attachmentId)),
        alt: String(node.attrs.alt ?? ''),
        'data-attachment-id': String(node.attrs.attachmentId),
      }),
    ];
  },
});

const imageFiles = (files: FileList | File[] | null | undefined) =>
  Array.from(files ?? []).filter((f) => f.type.startsWith('image/'));

function ToolbarButton({
  label,
  active,
  disabled,
  onClick,
  children,
}: {
  label: string;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <Button
      type="button"
      variant={active ? 'secondary' : 'ghost'}
      size="icon-sm"
      aria-label={label}
      title={label}
      aria-pressed={active}
      disabled={disabled}
      // Keep the selection in the editor when a toolbar button is pressed with the mouse.
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
    >
      {children}
    </Button>
  );
}

export const RichTextEditor = React.forwardRef<RichTextEditorHandle, Props>(function RichTextEditor(
  {
    label,
    initialContent,
    placeholder,
    autoFocus,
    disabled,
    invalid,
    onChange,
    onSubmit,
    onCancel,
    mentionSource,
    uploadImage,
    imageUrl,
    onError,
  },
  ref,
) {
  // The editor is created once, so everything it calls later goes through the latest props.
  const latest = React.useRef({ onChange, onSubmit, onCancel, mentionSource, uploadImage, onError });
  latest.current = { onChange, onSubmit, onCancel, mentionSource, uploadImage, onError };
  const editorRef = React.useRef<Editor | null>(null);
  const fileInput = React.useRef<HTMLInputElement>(null);
  const wrapper = React.useRef<HTMLDivElement>(null);
  const [uploading, setUploading] = React.useState(0);
  const [linkOpen, setLinkOpen] = React.useState(false);
  const [linkValue, setLinkValue] = React.useState('');
  const [linkError, setLinkError] = React.useState<string>();

  // Mention list state. The suggestion plugin calls back into this through the ref.
  type Suggest = {
    items: MentionOption[];
    command: (item: MentionOption) => void;
    left: number;
    top: number;
    index: number;
  };
  const [suggest, setSuggest] = React.useState<Suggest | null>(null);
  const suggestRef = React.useRef<Suggest | null>(null);
  const setSuggestion = (next: Suggest | null) => {
    suggestRef.current = next;
    setSuggest(next);
  };
  const listId = React.useId();

  async function insertImages(files: File[]) {
    const upload = latest.current.uploadImage;
    const editor = editorRef.current;
    if (!upload || !editor) return;
    for (const file of files) {
      setUploading((n) => n + 1);
      try {
        const attachmentId = await upload(file);
        editor
          .chain()
          .focus()
          .insertContent({ type: 'image', attrs: { attachmentId, alt: file.name } })
          .run();
      } catch (err) {
        latest.current.onError?.(err instanceof Error ? err.message : 'Could not upload the image');
      } finally {
        setUploading((n) => n - 1);
      }
    }
  }

  const extensions = React.useMemo(
    () => [
      StarterKit.configure({ heading: { levels: [1, 2, 3] }, horizontalRule: false }),
      Link.configure({
        openOnClick: false,
        autolink: true,
        protocols: ['http', 'https', 'mailto'],
        HTMLAttributes: { rel: 'noopener noreferrer nofollow', target: '_blank' },
      }),
      Placeholder.configure({ placeholder: placeholder ?? '' }),
      AttachmentImage.configure({ urlFor: imageUrl }),
      Extension.create({
        name: 'submitKeys',
        addKeyboardShortcuts() {
          return {
            'Mod-Enter': () => {
              latest.current.onSubmit?.();
              return true;
            },
            Escape: () => {
              if (suggestRef.current) return false; // the mention list handles it
              if (!latest.current.onCancel) return false;
              latest.current.onCancel();
              return true;
            },
          };
        },
      }),
      // The second type argument is the node's attributes. Without it TipTap assumes { id, label }.
      Mention.extend<MentionOptions<MentionOption, MentionOption>>({
        addAttributes() {
          return {
            memberId: { default: null, rendered: false },
            label: { default: null, rendered: false },
          };
        },
      }).configure({
        HTMLAttributes: { class: 'mention' },
        renderText: ({ node }) => `@${String(node.attrs.label)}`,
        renderHTML: ({ options, node }) => [
          'span',
          mergeAttributes(options.HTMLAttributes),
          `@${String(node.attrs.label)}`,
        ],
        suggestion: {
          char: '@',
          allowSpaces: false,
          items: async ({ query }: { query: string }) => {
            const source = latest.current.mentionSource;
            if (!source) return [];
            try {
              return await source(query);
            } catch {
              return [];
            }
          },
          command: ({ editor, range, props }) => {
            editor
              .chain()
              .focus()
              .insertContentAt(range, [
                { type: 'mention', attrs: { memberId: props.memberId, label: props.label } },
                { type: 'text', text: ' ' },
              ])
              .run();
          },
          render: () => {
            const place = (props: SuggestionProps<MentionOption, MentionOption>) => {
              const rect = props.clientRect?.();
              const box = wrapper.current?.getBoundingClientRect();
              setSuggestion({
                items: props.items,
                command: props.command,
                left: rect && box ? Math.max(0, rect.left - box.left) : 0,
                top: rect && box ? rect.bottom - box.top + 4 : 0,
                index: 0,
              });
            };
            return {
              onStart: place,
              onUpdate: place,
              onKeyDown: ({ event }) => {
                const s = suggestRef.current;
                if (!s) return false;
                if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                  const step = event.key === 'ArrowDown' ? 1 : -1;
                  const count = Math.max(1, s.items.length);
                  setSuggestion({ ...s, index: (s.index + step + count) % count });
                  return true;
                }
                if (event.key === 'Enter' || event.key === 'Tab') {
                  const item = s.items[s.index];
                  if (!item) return false;
                  s.command(item);
                  return true;
                }
                if (event.key === 'Escape') {
                  setSuggestion(null);
                  return true;
                }
                return false;
              },
              onExit: () => setSuggestion(null),
            };
          },
        },
      }),
    ],
    // The editor is created once. Props are read through `latest`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const editor = useEditor({
    extensions,
    content: initialContent ?? EMPTY_DOC,
    editable: !disabled,
    autofocus: autoFocus ? 'end' : false,
    immediatelyRender: false, // Next renders on the server first
    editorProps: {
      attributes: {
        role: 'textbox',
        'aria-multiline': 'true',
        'aria-label': label,
        class: 'min-h-24 px-3 py-2 outline-none',
      },
      handlePaste: (_view, event) => {
        const files = imageFiles(event.clipboardData?.files);
        if (files.length === 0 || !latest.current.uploadImage) return false;
        event.preventDefault();
        void insertImages(files);
        return true;
      },
      handleDrop: (_view, event) => {
        const files = imageFiles((event as DragEvent).dataTransfer?.files);
        if (files.length === 0 || !latest.current.uploadImage) return false;
        event.preventDefault();
        void insertImages(files);
        return true;
      },
    },
    onUpdate: ({ editor: e }) => latest.current.onChange?.(e.getJSON() as RichDoc, e.isEmpty),
  });
  editorRef.current = editor;

  React.useEffect(() => {
    editor?.setEditable(!disabled);
  }, [editor, disabled]);

  React.useImperativeHandle(
    ref,
    () => ({
      clear: () => editorRef.current?.commands.clearContent(true),
      focus: () => editorRef.current?.commands.focus('end'),
    }),
    [],
  );

  function applyLink() {
    if (!editor) return;
    const raw = linkValue.trim();
    if (raw === '') {
      editor.chain().focus().extendMarkRange('link').unsetLink().run();
      setLinkOpen(false);
      return;
    }
    // "example.com" is a fair thing to type; make it a web address. Anything else must already be safe.
    const href = safeHref(/^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`);
    if (!href) {
      setLinkError('Use a web address (https://) or an email address (mailto:)');
      return;
    }
    editor.chain().focus().extendMarkRange('link').setLink({ href }).run();
    setLinkOpen(false);
    setLinkError(undefined);
  }

  const on = (name: string, attrs?: Record<string, unknown>) => !!editor?.isActive(name, attrs);
  const can = !disabled && !!editor;

  return (
    <div
      ref={wrapper}
      className={cn(
        'relative rounded-input border bg-surface transition-colors focus-within:border-ring focus-within:outline-2 focus-within:outline-ring',
        invalid ? 'border-danger' : 'border-border hover:border-border-strong',
        disabled && 'opacity-60',
      )}
    >
      <div
        role="toolbar"
        aria-label={`${label} formatting`}
        className="flex flex-wrap items-center gap-0.5 border-b border-divider p-1"
      >
        <ToolbarButton label="Bold" active={on('bold')} disabled={!can} onClick={() => editor!.chain().focus().toggleBold().run()}>
          <Bold className="size-4" aria-hidden />
        </ToolbarButton>
        <ToolbarButton label="Italic" active={on('italic')} disabled={!can} onClick={() => editor!.chain().focus().toggleItalic().run()}>
          <Italic className="size-4" aria-hidden />
        </ToolbarButton>
        <ToolbarButton label="Strikethrough" active={on('strike')} disabled={!can} onClick={() => editor!.chain().focus().toggleStrike().run()}>
          <Strikethrough className="size-4" aria-hidden />
        </ToolbarButton>
        <ToolbarButton label="Inline code" active={on('code')} disabled={!can} onClick={() => editor!.chain().focus().toggleCode().run()}>
          <Code className="size-4" aria-hidden />
        </ToolbarButton>
        <ToolbarButton
          label="Link"
          active={on('link') || linkOpen}
          disabled={!can}
          onClick={() => {
            setLinkValue(String(editor!.getAttributes('link').href ?? ''));
            setLinkError(undefined);
            setLinkOpen((o) => !o);
          }}
        >
          <Link2 className="size-4" aria-hidden />
        </ToolbarButton>
        <span aria-hidden className="mx-1 h-5 w-px bg-divider" />
        {([1, 2, 3] as const).map((level) => {
          const Icon = [Heading1, Heading2, Heading3][level - 1]!;
          return (
            <ToolbarButton
              key={level}
              label={`Heading ${level}`}
              active={on('heading', { level })}
              disabled={!can}
              onClick={() => editor!.chain().focus().toggleHeading({ level }).run()}
            >
              <Icon className="size-4" aria-hidden />
            </ToolbarButton>
          );
        })}
        <ToolbarButton label="Bulleted list" active={on('bulletList')} disabled={!can} onClick={() => editor!.chain().focus().toggleBulletList().run()}>
          <List className="size-4" aria-hidden />
        </ToolbarButton>
        <ToolbarButton label="Numbered list" active={on('orderedList')} disabled={!can} onClick={() => editor!.chain().focus().toggleOrderedList().run()}>
          <ListOrdered className="size-4" aria-hidden />
        </ToolbarButton>
        <ToolbarButton label="Code block" active={on('codeBlock')} disabled={!can} onClick={() => editor!.chain().focus().toggleCodeBlock().run()}>
          <Terminal className="size-4" aria-hidden />
        </ToolbarButton>
        <ToolbarButton label="Quote" active={on('blockquote')} disabled={!can} onClick={() => editor!.chain().focus().toggleBlockquote().run()}>
          <Quote className="size-4" aria-hidden />
        </ToolbarButton>
        {uploadImage && (
          <>
            <ToolbarButton label="Add image" disabled={!can} onClick={() => fileInput.current?.click()}>
              <ImagePlus className="size-4" aria-hidden />
            </ToolbarButton>
            <input
              ref={fileInput}
              type="file"
              accept="image/png,image/jpeg,image/gif,image/webp"
              multiple
              className="sr-only"
              tabIndex={-1}
              aria-label="Choose images to add"
              onChange={(e) => {
                void insertImages(imageFiles(e.target.files));
                e.target.value = '';
              }}
            />
          </>
        )}
      </div>

      {linkOpen && (
        <form
          className="flex flex-wrap items-start gap-2 border-b border-divider p-2"
          onSubmit={(e) => {
            e.preventDefault();
            applyLink();
          }}
        >
          <div className="min-w-48 flex-1">
            <Input
              aria-label="Link address"
              aria-invalid={linkError ? true : undefined}
              value={linkValue}
              onChange={(e) => setLinkValue(e.target.value)}
              placeholder="https://example.com"
              autoFocus
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.stopPropagation();
                  setLinkOpen(false);
                  editor?.commands.focus();
                }
              }}
            />
            {linkError && (
              <p role="alert" className="mt-1 text-xs text-danger">
                {linkError}
              </p>
            )}
          </div>
          <Button type="submit" size="sm" variant="secondary">
            {linkValue.trim() === '' ? 'Remove link' : 'Apply'}
          </Button>
        </form>
      )}

      <EditorContent editor={editor} className={richContentClasses} />

      {uploading > 0 && (
        <p role="status" className="border-t border-divider px-3 py-1 text-xs text-muted-foreground">
          Uploading {uploading === 1 ? 'an image' : `${uploading} images`}…
        </p>
      )}

      {suggest && (
        <ul
          id={listId}
          role="listbox"
          aria-label="People to mention"
          style={{ left: suggest.left, top: suggest.top }}
          className="absolute z-20 max-h-56 min-w-48 overflow-y-auto rounded-input border-2 border-border-strong bg-elevated p-1 shadow-neo"
        >
          {suggest.items.length === 0 ? (
            <li className="px-2 py-1.5 text-xs text-muted-foreground">No one matches</li>
          ) : (
            suggest.items.map((item, i) => (
              <li
                key={item.memberId}
                role="option"
                aria-selected={i === suggest.index}
                onMouseDown={(e) => {
                  e.preventDefault();
                  suggest.command(item);
                }}
                className={cn(
                  'cursor-pointer rounded px-2 py-1.5 text-[13px]',
                  i === suggest.index ? 'bg-hover font-semibold' : 'hover:bg-hover',
                )}
              >
                {item.label}
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
});