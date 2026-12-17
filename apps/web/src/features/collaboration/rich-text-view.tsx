import * as React from 'react';
import {
  EMPTY_DOC,
  safeHref,
  sanitizeRichText,
  type RichDoc,
  type RichMark,
  type RichNode,
} from '@work/shared';
import { cn } from '@/lib/utils';

/**
 * Looks shared by the editor and the viewer, so what you write is what is shown. Written with
 * descendant selectors because the content is generated, not hand-written JSX.
 */
export const richContentClasses = cn(
  'text-[13px] leading-relaxed text-foreground break-words',
  '[&_p]:my-1.5 [&_h3]:mb-1 [&_h3]:mt-3 [&_h3]:text-base [&_h3]:font-bold',
  '[&_h4]:mb-1 [&_h4]:mt-3 [&_h4]:text-sm [&_h4]:font-bold [&_h5]:mb-1 [&_h5]:mt-2 [&_h5]:text-[13px] [&_h5]:font-bold',
  '[&_ul]:my-1.5 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:my-1.5 [&_ol]:list-decimal [&_ol]:pl-5',
  '[&_blockquote]:my-2 [&_blockquote]:border-l-2 [&_blockquote]:border-border-strong [&_blockquote]:pl-3 [&_blockquote]:text-muted-foreground',
  '[&_pre]:my-2 [&_pre]:overflow-x-auto [&_pre]:rounded-input [&_pre]:border [&_pre]:border-border [&_pre]:bg-elevated [&_pre]:p-3 [&_pre]:font-mono [&_pre]:text-xs',
  '[&_code]:rounded [&_code]:bg-elevated [&_code]:px-1 [&_code]:font-mono [&_code]:text-[12px] [&_pre_code]:bg-transparent [&_pre_code]:p-0',
  '[&_a]:text-link [&_a]:underline [&_a]:underline-offset-2',
  '[&_img]:my-1 [&_img]:inline-block [&_img]:max-h-64 [&_img]:max-w-full [&_img]:rounded-input [&_img]:border [&_img]:border-border-strong',
  '[&_.mention]:rounded [&_.mention]:bg-primary/15 [&_.mention]:px-1 [&_.mention]:font-semibold',
);

type Ctx = {
  /** Where an attached image is loaded from. */
  imageUrl: (attachmentId: string) => string;
};

function applyMarks(content: React.ReactNode, marks: RichMark[] | undefined, key: string) {
  let out = content;
  for (const mark of marks ?? []) {
    if (mark.type === 'bold') out = <strong>{out}</strong>;
    else if (mark.type === 'italic') out = <em>{out}</em>;
    else if (mark.type === 'strike') out = <s>{out}</s>;
    else if (mark.type === 'code') out = <code>{out}</code>;
    else if (mark.type === 'link') {
      // Checked again here, so a document that skipped the sanitizer still cannot emit a script link.
      const href = safeHref(mark.attrs?.href);
      if (href) {
        out = (
          <a key={key} href={href} target="_blank" rel="noopener noreferrer nofollow">
            {out}
          </a>
        );
      }
    }
  }
  return out;
}

function renderNode(node: RichNode, key: string, ctx: Ctx): React.ReactNode {
  const kids = () => node.content?.map((c, i) => renderNode(c, `${key}.${i}`, ctx));
  switch (node.type) {
    case 'text':
      return <React.Fragment key={key}>{applyMarks(node.text ?? '', node.marks, key)}</React.Fragment>;
    case 'paragraph':
      return <p key={key}>{kids()}</p>;
    case 'heading': {
      // The page already has an h1 and section titles, so content headings start at h3.
      const level = Math.min(3, Math.max(1, Number(node.attrs?.level ?? 2)));
      const Tag = (['h3', 'h4', 'h5'] as const)[level - 1]!;
      return <Tag key={key}>{kids()}</Tag>;
    }
    case 'bulletList':
      return <ul key={key}>{kids()}</ul>;
    case 'orderedList':
      return <ol key={key}>{kids()}</ol>;
    case 'listItem':
      return <li key={key}>{kids()}</li>;
    case 'blockquote':
      return <blockquote key={key}>{kids()}</blockquote>;
    case 'codeBlock':
      return (
        <pre key={key}>
          <code>{node.content?.map((c) => c.text ?? '').join('')}</code>
        </pre>
      );
    case 'hardBreak':
      return <br key={key} />;
    case 'mention':
      return (
        <span key={key} className="mention">
          @{String(node.attrs?.label ?? '')}
        </span>
      );
    case 'image':
      return (
        // eslint-disable-next-line @next/next/no-img-element -- served through the permission-checked attachment route
        <img
          key={key}
          src={ctx.imageUrl(String(node.attrs?.attachmentId ?? ''))}
          alt={String(node.attrs?.alt ?? '')}
          loading="lazy"
        />
      );
    default:
      return null;
  }
}

/**
 * Shows a stored document. It builds React elements, never HTML, so text is always text, and it
 * runs the same sanitizer as the server first: a script, an event handler, a `javascript:` link
 * or a remote image in the data is dropped here too.
 */
export function RichTextView({
  doc,
  imageUrl,
  className,
}: {
  doc: unknown;
  imageUrl: (attachmentId: string) => string;
  className?: string;
}) {
  const safe = React.useMemo<RichDoc>(() => {
    try {
      return sanitizeRichText(doc).doc;
    } catch {
      return EMPTY_DOC;
    }
  }, [doc]);
  return (
    <div className={cn(richContentClasses, className)}>
      {safe.content.map((n, i) => renderNode(n, String(i), { imageUrl }))}
    </div>
  );
}
