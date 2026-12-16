/**
 * Rich text (Phase 8A). Comments are stored as an editor document in JSON, plus a plain-text copy
 * for search. This file is the one definition of what a document may contain.
 *
 * The API runs `sanitizeRichText` on every save and the web app runs it again before rendering,
 * so a hand-made request or an old row can never put anything unsafe on the screen. Nothing here
 * produces HTML: the web app turns nodes into React elements, so text is always text.
 *
 * Unknown nodes are unwrapped (their allowed children are kept), unknown marks and attributes are
 * dropped, and links keep only http, https and mailto. A document that is not shaped like a
 * document, or that is too large, is refused.
 */

export const RICH_TEXT_LIMITS = {
  /** Serialized size of one document. */
  maxBytes: 100_000,
  maxNodes: 4_000,
  maxDepth: 12,
  /** Plain text of one document. Fits the `body_text` column. */
  maxText: 20_000,
  maxLinkLength: 2_000,
  maxLabelLength: 100,
} as const;

export type RichMark = { type: 'bold' | 'italic' | 'strike' | 'code' | 'link'; attrs?: { href: string } };

export type RichNode = {
  type: string;
  attrs?: Record<string, string | number>;
  content?: RichNode[];
  marks?: RichMark[];
  text?: string;
};
export type RichDoc = { type: 'doc'; content: RichNode[] };

export const EMPTY_DOC: RichDoc = { type: 'doc', content: [{ type: 'paragraph' }] };

export class RichTextError extends Error {}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LANGUAGE = /^[a-z0-9+#.-]{1,20}$/i;
const SAFE_PROTOCOLS = new Set(['http:', 'https:', 'mailto:']);
// Control characters except tab and newline, plus bidirectional overrides that disguise text.
// eslint-disable-next-line no-control-regex
const UNSAFE_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g;

const INLINE = ['text', 'hardBreak', 'mention', 'image'] as const;
const HEADING_INLINE = ['text', 'hardBreak', 'mention'] as const;
const BLOCK = ['paragraph', 'heading', 'bulletList', 'orderedList', 'codeBlock', 'blockquote'] as const;
const ITEM_BLOCK = ['paragraph', 'bulletList', 'orderedList', 'codeBlock', 'blockquote'] as const;
const QUOTE_BLOCK = ['paragraph', 'bulletList', 'orderedList', 'codeBlock'] as const;

/** Which child types each node type accepts. A type missing from this map has no children. */
const CHILDREN: Record<string, readonly string[]> = {
  doc: BLOCK,
  paragraph: INLINE,
  heading: HEADING_INLINE,
  bulletList: ['listItem'],
  orderedList: ['listItem'],
  listItem: ITEM_BLOCK,
  codeBlock: ['text'],
  blockquote: QUOTE_BLOCK,
};

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const clean = (s: string) => s.replace(UNSAFE_CHARS, '');

/** A link target that is safe to put in an `href`, or null. Relative and script URLs are refused. */
export function safeHref(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const raw = clean(value).trim();
  if (raw.length === 0 || raw.length > RICH_TEXT_LIMITS.maxLinkLength) return null;
  try {
    const url = new URL(raw);
    return SAFE_PROTOCOLS.has(url.protocol) ? url.toString() : null;
  } catch {
    return null;
  }
}

function cleanMarks(value: unknown, inCode: boolean): RichMark[] | undefined {
  if (inCode || !Array.isArray(value)) return undefined;
  const seen = new Set<string>();
  const out: RichMark[] = [];
  for (const raw of value) {
    if (!isObject(raw) || typeof raw.type !== 'string' || seen.has(raw.type)) continue;
    if (raw.type === 'link') {
      const href = safeHref(isObject(raw.attrs) ? raw.attrs.href : null);
      if (href) {
        seen.add('link');
        out.push({ type: 'link', attrs: { href } });
      }
    } else if (['bold', 'italic', 'strike', 'code'].includes(raw.type)) {
      seen.add(raw.type);
      out.push({ type: raw.type as RichMark['type'] });
    }
  }
  return out.length > 0 ? out : undefined;
}

type State = { nodes: number; mentionIds: Set<string>; imageIds: Set<string> };

function attrsFor(type: string, raw: unknown): RichNode['attrs'] | null {
  const a = isObject(raw) ? raw : {};
  if (type === 'heading') {
    const level = Number(a.level);
    return { level: level >= 1 && level <= 3 ? Math.trunc(level) : 2 };
  }
  if (type === 'codeBlock') {
    return typeof a.language === 'string' && LANGUAGE.test(a.language)
      ? { language: a.language }
      : undefined;
  }
  if (type === 'mention') {
    if (typeof a.memberId !== 'string' || !UUID.test(a.memberId)) return null;
    const label = typeof a.label === 'string' ? clean(a.label).trim() : '';
    return {
      memberId: a.memberId.toLowerCase(),
      label: label.slice(0, RICH_TEXT_LIMITS.maxLabelLength) || 'member',
    };
  }
  if (type === 'image') {
    // Images are always attachments of the issue. A remote or data URL is never accepted.
    if (typeof a.attachmentId !== 'string' || !UUID.test(a.attachmentId)) return null;
    const alt = typeof a.alt === 'string' ? clean(a.alt).trim().slice(0, 200) : '';
    return { attachmentId: a.attachmentId.toLowerCase(), alt };
  }
  return undefined;
}

function walk(
  raw: unknown,
  parent: string,
  depth: number,
  state: State,
  inCode: boolean,
): RichNode[] {
  if (!isObject(raw) || typeof raw.type !== 'string') return [];
  if (depth > RICH_TEXT_LIMITS.maxDepth) throw new RichTextError('The text is nested too deeply');
  if (++state.nodes > RICH_TEXT_LIMITS.maxNodes) throw new RichTextError('The text is too long');

  const type = raw.type;
  const allowed = CHILDREN[parent] ?? [];
  const children = () =>
    Array.isArray(raw.content)
      ? raw.content.flatMap((c) => walk(c, parent, depth + 1, state, inCode))
      : [];

  // Not allowed here: drop the node but keep whatever allowed content it wrapped.
  if (!allowed.includes(type)) return children();

  if (type === 'text') {
    const text = typeof raw.text === 'string' ? clean(raw.text) : '';
    if (text.length === 0) return [];
    const marks = cleanMarks(raw.marks, inCode);
    return [marks ? { type: 'text', text, marks } : { type: 'text', text }];
  }
  if (type === 'hardBreak') return [{ type: 'hardBreak' }];

  const attrs = attrsFor(type, raw.attrs);
  if (attrs === null) return []; // a mention or image without a valid id
  if (type === 'mention') state.mentionIds.add(String(attrs!.memberId));
  if (type === 'image') state.imageIds.add(String(attrs!.attachmentId));

  const node: RichNode = { type };
  if (attrs) node.attrs = attrs;
  if (CHILDREN[type]) {
    const content = Array.isArray(raw.content)
      ? raw.content.flatMap((c) => walk(c, type, depth + 1, state, inCode || type === 'codeBlock'))
      : [];
    // Lists and list items cannot be empty. Blocks that hold text may be.
    if (content.length === 0 && (type === 'bulletList' || type === 'orderedList' || type === 'listItem')) {
      return [];
    }
    if (content.length > 0) node.content = content;
  }
  return [node];
}

export type SanitizedRichText = {
  doc: RichDoc;
  /** Plain-text copy for search and previews. */
  text: string;
  /** Members named by mention nodes. The server keeps only those who can see the project. */
  mentionIds: string[];
  /** Attachments shown by image nodes. The server keeps only those of this issue. */
  imageIds: string[];
};

/** Plain text of a document: blocks on their own lines, mentions as @name, images as nothing. */
export function plainText(doc: RichDoc): string {
  const lines: string[] = [];
  const inline = (nodes: RichNode[] | undefined): string =>
    (nodes ?? [])
      .map((n) => {
        if (n.type === 'text') return n.text ?? '';
        if (n.type === 'hardBreak') return '\n';
        if (n.type === 'mention') return `@${String(n.attrs?.label ?? '')}`;
        return '';
      })
      .join('');
  const block = (n: RichNode): void => {
    if (n.type === 'bulletList' || n.type === 'orderedList' || n.type === 'blockquote') {
      (n.content ?? []).forEach(block);
    } else if (n.type === 'listItem') {
      (n.content ?? []).forEach(block);
    } else {
      const line = inline(n.content);
      if (line.trim().length > 0) lines.push(line);
    }
  };
  doc.content.forEach(block);
  return lines.join('\n');
}

/**
 * Turns anything into a safe document, or throws RichTextError when it is not a document at all,
 * is too large, or has no content worth saving. Safe to call on its own output.
 */
export function sanitizeRichText(input: unknown): SanitizedRichText {
  if (!isObject(input) || input.type !== 'doc') throw new RichTextError('Write something');
  if (JSON.stringify(input).length > RICH_TEXT_LIMITS.maxBytes) {
    throw new RichTextError('The text is too long');
  }
  const state: State = { nodes: 0, mentionIds: new Set(), imageIds: new Set() };
  const content = Array.isArray(input.content)
    ? input.content.flatMap((c) => walk(c, 'doc', 1, state, false))
    : [];
  const doc: RichDoc = { type: 'doc', content: content.length > 0 ? content : [{ type: 'paragraph' }] };
  const text = plainText(doc);
  if (text.length > RICH_TEXT_LIMITS.maxText) throw new RichTextError('The text is too long');
  if (text.trim().length === 0 && state.imageIds.size === 0) {
    throw new RichTextError('Write something');
  }
  return { doc, text, mentionIds: [...state.mentionIds], imageIds: [...state.imageIds] };
}

/**
 * After the server has checked ids against the database: mentions of people who may not be named
 * become plain "@name" text, and images that are not usable attachments are removed.
 * Returns the document and its plain text again.
 */
export function keepRefs(
  doc: RichDoc,
  keep: { mentions: ReadonlySet<string>; images: ReadonlySet<string> },
): { doc: RichDoc; text: string } {
  const visit = (nodes: RichNode[]): RichNode[] =>
    nodes.flatMap((n): RichNode[] => {
      if (n.type === 'mention' && !keep.mentions.has(String(n.attrs?.memberId))) {
        return [{ type: 'text', text: `@${String(n.attrs?.label ?? 'member')}` }];
      }
      if (n.type === 'image' && !keep.images.has(String(n.attrs?.attachmentId))) return [];
      return n.content ? [{ ...n, content: visit(n.content) }] : [n];
    });
  const next: RichDoc = { type: 'doc', content: visit(doc.content) };
  if (next.content.length === 0) next.content = [{ type: 'paragraph' }];
  return { doc: next, text: plainText(next) };
}
