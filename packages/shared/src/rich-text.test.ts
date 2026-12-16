import { describe, expect, it } from 'vitest';
import {
  RICH_TEXT_LIMITS,
  RichTextError,
  keepRefs,
  safeHref,
  sanitizeRichText,
  type RichDoc,
} from './rich-text';

const id = '11111111-1111-4111-8111-111111111111';
const para = (...content: object[]) => ({ type: 'paragraph', content });
const text = (t: string, marks?: object[]) => ({ type: 'text', text: t, ...(marks ? { marks } : {}) });
const doc = (...content: object[]) => ({ type: 'doc', content });

describe('sanitizeRichText', () => {
  it('keeps headings, lists, code blocks, links and marks', () => {
    const input = doc(
      { type: 'heading', attrs: { level: 2 }, content: [text('Title')] },
      { type: 'bulletList', content: [{ type: 'listItem', content: [para(text('one', [{ type: 'bold' }]))] }] },
      { type: 'orderedList', content: [{ type: 'listItem', content: [para(text('two'))] }] },
      { type: 'codeBlock', attrs: { language: 'ts' }, content: [text('const a = 1;')] },
      para(text('site', [{ type: 'link', attrs: { href: 'https://example.com' } }])),
    );
    const out = sanitizeRichText(input);
    expect(out.doc.content.map((n) => n.type)).toEqual([
      'heading',
      'bulletList',
      'orderedList',
      'codeBlock',
      'paragraph',
    ]);
    expect(out.text).toBe('Title\none\ntwo\nconst a = 1;\nsite');
  });

  it('is idempotent', () => {
    const once = sanitizeRichText(doc(para(text('hi', [{ type: 'italic' }]))));
    expect(sanitizeRichText(once.doc).doc).toEqual(once.doc);
  });

  it('allows only http, https and mailto links', () => {
    expect(safeHref('https://example.com/a?b=1')).toBe('https://example.com/a?b=1');
    expect(safeHref('mailto:a@example.com')).toBe('mailto:a@example.com');
    for (const bad of [
      'javascript:alert(1)',
      ' JaVaScRiPt:alert(1)',
      'java\tscript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'vbscript:x',
      '/relative',
      '//evil.test',
      '',
      null,
      42,
    ]) {
      expect(safeHref(bad)).toBeNull();
    }
  });

  it('drops unsafe links but keeps their text', () => {
    const out = sanitizeRichText(
      doc(para(text('click', [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }]))),
    );
    expect(JSON.stringify(out.doc)).not.toContain('javascript');
    expect(out.text).toBe('click');
  });

  it('removes unknown nodes, marks and attributes', () => {
    const out = sanitizeRichText(
      doc(
        { type: 'script', content: [text('alert(1)')] },
        { type: 'iframe', attrs: { src: 'https://evil.test' } },
        {
          type: 'paragraph',
          attrs: { onclick: 'alert(1)', style: 'x' },
          content: [
            { type: 'text', text: 'ok', attrs: { onmouseover: 'x' }, marks: [{ type: 'underline' }, { type: 'highlight', attrs: { color: 'red' } }] },
          ],
        },
      ),
    );
    const json = JSON.stringify(out.doc);
    expect(json).not.toMatch(/script|iframe|onclick|onmouseover|style|highlight|underline|evil/);
    expect(out.text).toBe('ok');
  });

  it('keeps script text as text', () => {
    const out = sanitizeRichText(doc(para(text('<script>alert(1)</script>'))));
    expect(out.text).toBe('<script>alert(1)</script>');
  });

  it('removes control and bidirectional override characters', () => {
    const out = sanitizeRichText(doc(para(text('a\u0000b\u202Ec\u0007d'))));
    expect(out.text).toBe('abcd');
  });

  it('refuses images that are not attachments and reports attachment ids', () => {
    const out = sanitizeRichText(
      doc(
        para(
          { type: 'image', attrs: { src: 'https://evil.test/x.png' } },
          { type: 'image', attrs: { src: 'data:image/png;base64,AAAA', attachmentId: 'nope' } },
          { type: 'image', attrs: { attachmentId: id, alt: 'a chart', src: 'https://evil.test/y.png' } },
          text('after'),
        ),
      ),
    );
    expect(out.imageIds).toEqual([id]);
    expect(JSON.stringify(out.doc)).not.toMatch(/evil|data:|nope|"src"/);
  });

  it('does not nest blocks the editor cannot produce', () => {
    const out = sanitizeRichText(
      doc({ type: 'paragraph', content: [{ type: 'bulletList', content: [{ type: 'listItem', content: [para(text('x'))] }] }] }),
    );
    expect(out.doc.content[0]!.content?.some((n) => n.type === 'bulletList')).not.toBe(true);
  });

  it('collects mention ids and limits heading levels', () => {
    const out = sanitizeRichText(
      doc(
        { type: 'heading', attrs: { level: 9 }, content: [text('H')] },
        para({ type: 'mention', attrs: { memberId: id.toUpperCase(), label: ' Ada ' } }, { type: 'mention', attrs: { memberId: 'bad' } }),
      ),
    );
    expect(out.mentionIds).toEqual([id]);
    expect(out.doc.content[0]!.attrs).toEqual({ level: 2 });
    expect(out.text).toBe('H\n@Ada');
  });

  it('refuses what is not a document, is empty, or is too large or deep', () => {
    for (const bad of [null, 'text', [], { type: 'paragraph' }, doc(), doc(para(text('   ')))]) {
      expect(() => sanitizeRichText(bad)).toThrow(RichTextError);
    }
    expect(() => sanitizeRichText(doc(para(text('x'.repeat(RICH_TEXT_LIMITS.maxText + 1)))))).toThrow(RichTextError);
    let deep: object = para(text('x'));
    for (let i = 0; i < 30; i++) deep = { type: 'blockquote', content: [deep] };
    expect(() => sanitizeRichText(doc(deep))).toThrow(RichTextError);
    const many = doc(...Array.from({ length: RICH_TEXT_LIMITS.maxNodes + 1 }, () => para()));
    expect(() => sanitizeRichText(many)).toThrow(RichTextError);
  });

  it('accepts an image-only body', () => {
    const out = sanitizeRichText(doc(para({ type: 'image', attrs: { attachmentId: id } })));
    expect(out.imageIds).toEqual([id]);
  });
});

describe('keepRefs', () => {
  const source = sanitizeRichText(
    doc(
      para(
        { type: 'mention', attrs: { memberId: id, label: 'Ada' } },
        text(' and '),
        { type: 'mention', attrs: { memberId: '22222222-2222-4222-8222-222222222222', label: 'Bob' } },
        { type: 'image', attrs: { attachmentId: id } },
      ),
    ),
  ).doc as RichDoc;

  it('turns mentions that are not kept into plain text and removes unknown images', () => {
    const out = keepRefs(source, { mentions: new Set([id]), images: new Set() });
    expect(JSON.stringify(out.doc)).toContain('"type":"mention"');
    expect(JSON.stringify(out.doc)).not.toContain('"type":"image"');
    expect(out.text).toBe('@Ada and @Bob');
  });

  it('keeps images that were confirmed', () => {
    const out = keepRefs(source, { mentions: new Set(), images: new Set([id]) });
    expect(JSON.stringify(out.doc)).toContain('"type":"image"');
    expect(JSON.stringify(out.doc)).not.toContain('"type":"mention"');
  });
});
