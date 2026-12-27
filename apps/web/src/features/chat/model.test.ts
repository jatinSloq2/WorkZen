import { sanitizeChatBody, type ChatMessageDto, type RichDoc } from '@work/shared';
import { describe, expect, it } from 'vitest';
import { docToText, linkifyDoc, quoteOf, startsGroup, textToDoc, unreadStart } from './model';

const message = (id: string, over: Partial<ChatMessageDto> = {}): ChatMessageDto => ({
  id,
  seq: Number(id),
  authorId: 'a',
  authorName: 'Ann',
  authorLeft: false,
  mine: false,
  body: textToDoc(`m${id}`),
  createdAt: '2026-12-27T10:00:00.000Z',
  editedAt: null,
  deleted: false,
  editableUntil: null,
  replyTo: null,
  ...over,
});

const links = (doc: RichDoc) =>
  doc.content
    .flatMap((b) => b.content ?? [])
    .flatMap((n) => n.marks ?? [])
    .map((m) => m.attrs?.href);

describe('message text', () => {
  it('keeps line breaks through the server’s sanitizer', () => {
    const text = 'one\r\ntwo\n\nthree  spaced';
    const { doc } = sanitizeChatBody(textToDoc(text));
    expect(docToText(doc)).toBe('one\ntwo\n\nthree  spaced');
  });

  it('keeps markup as plain text', () => {
    const text = '<img src=x onerror=alert(1)> **not bold**';
    expect(docToText(sanitizeChatBody(textToDoc(text)).doc)).toBe(text);
  });

  it('makes web addresses clickable, and nothing else', () => {
    const doc = linkifyDoc(
      textToDoc('see https://example.com/a_(b). or (www.example.org), not javascript:alert(1)'),
    );
    expect(links(doc)).toEqual(['https://example.com/a_(b)', 'https://www.example.org/']);
    expect(docToText(doc)).toContain('(www.example.org), not javascript:alert(1)');
  });

  it('keeps the formatting of older messages', () => {
    const old: RichDoc = {
      type: 'doc',
      content: [
        {
          type: 'bulletList',
          content: [
            {
              type: 'listItem',
              content: [
                {
                  type: 'paragraph',
                  content: [{ type: 'text', text: 'bold', marks: [{ type: 'bold' }] }],
                },
              ],
            },
          ],
        },
      ],
    };
    expect(linkifyDoc(old)).toEqual(old);
    expect(docToText(old)).toBe('- bold');
  });
});

describe('quotes', () => {
  it('carries no text once the message is deleted', () => {
    const gone = message('1', { deleted: true, body: null });
    expect(quoteOf(gone)).toMatchObject({ deleted: true, text: null });
  });
});

describe('unread and grouping', () => {
  const items = [
    message('1'),
    message('2'),
    message('3', { mine: true }),
    message('4', { deleted: true, body: null }),
    message('5'),
  ];

  it('finds the first unread among other people’s messages', () => {
    expect(unreadStart(items, 0)).toEqual({ id: null, complete: true });
    expect(unreadStart(items, 1)).toEqual({ id: '5', complete: true });
    expect(unreadStart(items, 2)).toEqual({ id: '2', complete: true });
    expect(unreadStart(items, 9)).toEqual({ id: '1', complete: false });
  });

  it('starts a new group for another person, another day or a former member', () => {
    const [one, two] = items as [ChatMessageDto, ChatMessageDto];
    expect(startsGroup(undefined, one, false)).toBe(true);
    expect(startsGroup(one, two, false)).toBe(false);
    expect(startsGroup(one, { ...two, authorId: 'b' }, false)).toBe(true);
    expect(startsGroup(one, { ...two, createdAt: '2026-12-28T10:00:00.000Z' }, false)).toBe(true);
    expect(startsGroup({ ...one, authorId: null }, { ...two, authorId: null }, false)).toBe(true);
  });
});
