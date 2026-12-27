/** The plain parts of the chat screens: text in and out, dates, grouping and unread. */
import {
  CHAT_LIMITS,
  safeHref,
  type ChatMessageDto,
  type ChatPresenceDto,
  type ChatQuoteDto,
  type RichDoc,
  type RichNode,
} from '@work/shared';

// ---------- Text ----------

export const normalise = (text: string) => text.replace(/\r\n?/g, '\n').trim();

/** What the plain message box sends: one paragraph, with a break for every new line. */
export function textToDoc(text: string): RichDoc {
  const content: RichNode[] = [];
  normalise(text)
    .split('\n')
    .forEach((line, i) => {
      if (i > 0) content.push({ type: 'hardBreak' });
      if (line) content.push({ type: 'text', text: line });
    });
  return { type: 'doc', content: [{ type: 'paragraph', content }] };
}

const isBlank = (n: RichNode) =>
  n.type === 'paragraph' &&
  (n.content ?? []).every((c) => c.type === 'hardBreak' || (c.type === 'text' && !c.text?.trim()));

/** Empty lines before and after the words only make a bubble tall. */
export function trimDoc(doc: RichDoc): RichDoc {
  let from = 0;
  let to = doc.content.length;
  while (from < to && isBlank(doc.content[from]!)) from++;
  while (to > from && isBlank(doc.content[to - 1]!)) to--;
  return { ...doc, content: doc.content.slice(from, to) };
}

/** A stored message as plain text, for editing, copying and quoting. Older ones had formatting. */
export function docToText(doc: RichDoc | null): string {
  const inline = (nodes: RichNode[] = []) =>
    nodes
      .map((n) => {
        if (n.type === 'text') return n.text ?? '';
        if (n.type === 'hardBreak') return '\n';
        if (n.type === 'mention') return `@${String(n.attrs?.label ?? '')}`;
        return '';
      })
      .join('');
  const block = (n: RichNode): string => {
    if (n.type === 'bulletList' || n.type === 'orderedList') {
      return (n.content ?? [])
        .map((item, i) => `${n.type === 'orderedList' ? `${i + 1}.` : '-'} ${block(item)}`)
        .join('\n');
    }
    if (n.type === 'listItem' || n.type === 'blockquote') {
      return (n.content ?? []).map(block).join('\n');
    }
    return inline(n.content);
  };
  return doc ? doc.content.map(block).join('\n') : '';
}

const URL_IN_TEXT = /\b(?:https?:\/\/|www\.)[^\s<>"]+/gi;
/** More than this in one message stays as text, so the document never grows past its limits. */
const MAX_LINKS = 50;

const count = (text: string, char: string) => text.split(char).length - 1;

/** Punctuation at the end of a sentence is not part of the address. */
function trimUrl(url: string): string {
  let out = url;
  for (;;) {
    const last = out.slice(-1);
    const extraBracket = last === ')' && count(out, ')') > count(out, '(');
    if (!extraBracket && !/[.,;:!?'\]}]/.test(last)) return out;
    out = out.slice(0, -1);
  }
}

function linkText(node: RichNode, budget: { left: number }): RichNode[] {
  const text = node.text ?? '';
  if (node.marks?.some((m) => m.type === 'link' || m.type === 'code')) return [node];
  const out: RichNode[] = [];
  let done = 0;
  const plain = (to: number) => {
    if (to > done) out.push({ ...node, text: text.slice(done, to) });
  };
  for (const match of text.matchAll(URL_IN_TEXT)) {
    if (budget.left === 0) break;
    const url = trimUrl(match[0]);
    if (!/^(?:https?:\/\/.|www\..)/i.test(url)) continue;
    const href = safeHref(/^www\./i.test(url) ? `https://${url}` : url);
    if (!href) continue;
    const at = match.index ?? 0;
    plain(at);
    out.push({
      type: 'text',
      text: url,
      marks: [...(node.marks ?? []), { type: 'link', attrs: { href } }],
    });
    done = at + url.length;
    budget.left -= 1;
  }
  if (out.length === 0) return [node];
  plain(text.length);
  return out;
}

/** Makes web addresses clickable. It only adds link marks: nothing here produces HTML. */
export function linkifyDoc(doc: RichDoc): RichDoc {
  const budget = { left: MAX_LINKS };
  const visit = (nodes: RichNode[]): RichNode[] =>
    nodes.flatMap((n): RichNode[] => {
      if (n.type === 'text') return linkText(n, budget);
      if (n.type === 'codeBlock' || !n.content) return [n];
      return [{ ...n, content: visit(n.content) }];
    });
  return { type: 'doc', content: visit(doc.content) };
}

/** The quote shown above a reply. A deleted message has no text to quote. */
export const quoteOf = (m: ChatMessageDto): ChatQuoteDto => ({
  id: m.id,
  seq: m.seq,
  authorName: m.authorName,
  mine: m.mine,
  text: m.deleted
    ? null
    : (docToText(m.body) || (m.file?.name ?? '')).slice(0, CHAT_LIMITS.previewChars),
  deleted: m.deleted,
});

/** An id for a message before the server has it. `randomUUID` needs https, so it is not used. */
export function newId(): string {
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6]! & 0x0f) | 0x40;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const hex = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

// ---------- Dates ----------

const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();

const yesterdayOf = (now: Date) => {
  const d = new Date(now);
  d.setDate(d.getDate() - 1);
  return d;
};

/**
 * Which day a message belongs to. Before the page is live the server's clock and the reader's may
 * differ, so both use UTC and draw the same thing.
 */
export const dayKey = (iso: string, local: boolean) =>
  local ? new Date(iso).toDateString() : iso.slice(0, 10);

export function dayLabel(iso: string, now = new Date()): string {
  const date = new Date(iso);
  if (sameDay(date, now)) return 'Today';
  if (sameDay(date, yesterdayOf(now))) return 'Yesterday';
  return date.toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'long',
    year: date.getFullYear() === now.getFullYear() ? undefined : 'numeric',
  });
}

export const timeOf = (iso: string) =>
  new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });

export function presenceText(presence: ChatPresenceDto, now = new Date()): string {
  if (presence.online) return 'online';
  if (!presence.lastSeenAt) return '';
  const day = dayLabel(presence.lastSeenAt, now);
  const on = day === 'Today' || day === 'Yesterday' ? day.toLowerCase() : `on ${day}`;
  return `last seen ${on} at ${timeOf(presence.lastSeenAt)}`;
}

/** The time on a row of the conversation list. */
export function listTime(iso: string, now = new Date()): string {
  const date = new Date(iso);
  if (sameDay(date, now)) return timeOf(iso);
  if (sameDay(date, yesterdayOf(now))) return 'Yesterday';
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

// ---------- Unread and grouping ----------

/**
 * The first unread message: the server counts the newest `unread` messages of other people that
 * are not deleted. `complete` is false when older ones must be loaded to find it.
 */
export function unreadStart(
  items: ChatMessageDto[],
  unread: number,
): { id: string | null; complete: boolean } {
  if (unread <= 0) return { id: null, complete: true };
  let found = 0;
  let id: string | null = null;
  for (let i = items.length - 1; i >= 0; i--) {
    const m = items[i]!;
    if (m.mine || m.deleted) continue;
    id = m.id;
    if (++found === unread) return { id, complete: true };
  }
  return { id, complete: false };
}

/** Whether a message opens a new run from one person, which carries the name and avatar. */
export const startsGroup = (
  previous: { authorId: string | null; createdAt: string } | undefined,
  message: { authorId: string | null; createdAt: string },
  local: boolean,
) =>
  !previous ||
  // Two former members cannot be told apart, so they are never joined.
  previous.authorId === null ||
  previous.authorId !== message.authorId ||
  dayKey(previous.createdAt, local) !== dayKey(message.createdAt, local);
