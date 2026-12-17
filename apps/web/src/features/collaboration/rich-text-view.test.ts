import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { RichTextView } from './rich-text-view';

const imageUrl = (id: string) => `/img/${id}`;
const render = (doc: unknown) => renderToStaticMarkup(createElement(RichTextView, { doc, imageUrl }));
const para = (...content: object[]) => ({ type: 'paragraph', content });
const text = (t: string, marks?: object[]) => ({ type: 'text', text: t, ...(marks ? { marks } : {}) });
const doc = (...content: object[]) => ({ type: 'doc', content });
const id = '11111111-1111-4111-8111-111111111111';

describe('RichTextView', () => {
  it('shows script text as text, never as a script', () => {
    const html = render(doc(para(text('<script>alert(1)</script><img src=x onerror=alert(1)>'))));
    expect(html).not.toContain('<script');
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
  });

  it('drops unsafe links, event handlers and unknown nodes from stored data', () => {
    const html = render(
      doc(
        { type: 'iframe', attrs: { src: 'https://evil.test' } },
        { type: 'script', content: [text('alert(1)')] },
        {
          type: 'paragraph',
          attrs: { onclick: 'alert(1)' },
          content: [
            text('go', [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }]),
            { type: 'image', attrs: { src: 'https://evil.test/x.png', onerror: 'alert(1)' } },
          ],
        },
      ),
    );
    expect(html).not.toMatch(/javascript:|onclick|onerror|iframe|<script|evil\.test/i);
    expect(html).toContain('go');
  });

  it('renders safe links with noopener, and only http, https and mailto', () => {
    const html = render(
      doc(
        para(
          text('web', [{ type: 'link', attrs: { href: 'https://example.com/a' } }]),
          text(' mail', [{ type: 'link', attrs: { href: 'mailto:a@example.com' } }]),
          text(' data', [{ type: 'link', attrs: { href: 'data:text/html,<b>x</b>' } }]),
        ),
      ),
    );
    expect(html).toContain('href="https://example.com/a"');
    expect(html).toContain('href="mailto:a@example.com"');
    expect(html).toContain('rel="noopener noreferrer nofollow"');
    expect(html).not.toContain('data:text/html');
  });

  it('loads attachment images only through the given route', () => {
    const html = render(doc(para({ type: 'image', attrs: { attachmentId: id, alt: 'a shot' } })));
    expect(html).toContain(`src="/img/${id}"`);
    expect(html).toContain('alt="a shot"');
  });

  it('renders structure: headings start at h3, lists, code and mentions', () => {
    const html = render(
      doc(
        { type: 'heading', attrs: { level: 1 }, content: [text('Title')] },
        { type: 'bulletList', content: [{ type: 'listItem', content: [para(text('one'))] }] },
        { type: 'codeBlock', content: [text('a < b')] },
        para({ type: 'mention', attrs: { memberId: id, label: 'Ada' } }),
      ),
    );
    expect(html).toContain('<h3>Title</h3>');
    expect(html).toContain('<ul><li><p>one</p></li></ul>');
    expect(html).toContain('<pre><code>a &lt; b</code></pre>');
    expect(html).toContain('>@Ada</span>');
  });

  it('shows nothing for data that is not a document', () => {
    for (const bad of [null, 'text', 42, { type: 'paragraph' }, doc()]) {
      expect(() => render(bad)).not.toThrow();
      expect(render(bad)).not.toContain('<script');
    }
  });
});
