import { describe, expect, it } from 'vitest';
import {
  FULLTEXT_STOPWORDS,
  SEARCH_LIMITS,
  highlightParts,
  planTextMatch,
  searchQuerySchema,
  searchTerms,
  snippetParts,
} from './index';

describe('search terms', () => {
  it('keeps words, lower-cases them and drops repeats', () => {
    expect(searchTerms('Login  BUG, login!')).toEqual(['login', 'bug']);
    expect(searchTerms('user_id über 日本語')).toEqual(['user_id', 'über', '日本語']);
  });

  it('drops everything that could be a search operator', () => {
    expect(searchTerms('+must -not "a phrase" (group) ~x <y >z * @ \\')).toEqual(['must', 'not', 'a', 'phrase', 'group', 'x', 'y', 'z']);
    expect(searchTerms('+++ --- ***')).toEqual([]);
  });

  it('limits how many words and how long they are', () => {
    const many = Array.from({ length: 20 }, (_, i) => `word${i}`).join(' ');
    expect(searchTerms(many)).toHaveLength(SEARCH_LIMITS.maxTerms);
    expect(searchTerms('x'.repeat(200))[0]).toHaveLength(SEARCH_LIMITS.maxTermChars);
  });
});

describe('how text is matched', () => {
  it('uses full-text for ordinary words, each as a required prefix', () => {
    const plan = planTextMatch('Login bug');
    expect(plan).toEqual({ mode: 'fulltext', terms: ['login', 'bug'], boolean: '+login* +bug*' });
  });

  it('never puts an operator into the boolean query', () => {
    const plan = planTextMatch('+login -bug "quoted" (x)')!;
    expect(plan.mode).toBe('like'); // "x" is too short for the index
    const ft = planTextMatch('+login -bug "quoted"')!;
    expect(ft.mode === 'fulltext' && ft.boolean).toBe('+login* +bug* +quoted*');
  });

  it('falls back to a substring match for short words', () => {
    expect(planTextMatch('ui')).toEqual({ mode: 'like', terms: ['ui'] });
    expect(planTextMatch('fix ui')!.mode).toBe('like');
    expect(planTextMatch('WEB-12')!.mode).toBe('like');
  });

  it('falls back when the query is only stop words, and drops them otherwise', () => {
    expect(FULLTEXT_STOPWORDS.has('the')).toBe(true);
    expect(planTextMatch('the')).toEqual({ mode: 'like', terms: ['the'] });
    expect(planTextMatch('how to')).toEqual({ mode: 'like', terms: ['how', 'to'] });
    expect(planTextMatch('the login')).toEqual({ mode: 'fulltext', terms: ['login'], boolean: '+login*' });
  });

  it('has nothing to match when there are no words', () => {
    expect(planTextMatch('')).toBeNull();
    expect(planTextMatch('--- ***')).toBeNull();
  });
});

describe('marking matches', () => {
  it('splits text into parts and marks the words, ignoring case', () => {
    expect(highlightParts('Fix the Login page', ['login'])).toEqual([
      { text: 'Fix the ', match: false },
      { text: 'Login', match: true },
      { text: ' page', match: false },
    ]);
  });

  it('shows markup as plain text and matches words inside it', () => {
    const parts = highlightParts('<script>alert(1)</script>', ['alert']);
    expect(parts.map((p) => p.text).join('')).toBe('<script>alert(1)</script>');
    expect(parts.filter((p) => p.match).map((p) => p.text)).toEqual(['alert']);
  });

  it('is safe with characters that are special in patterns', () => {
    expect(() => highlightParts('a.b (c) [d]', ['.', '(', '[', '$', '\\'])).not.toThrow();
    expect(highlightParts('a.b', ['.'])).toEqual([
      { text: 'a', match: false },
      { text: '.', match: true },
      { text: 'b', match: false },
    ]);
  });

  it('returns the text as one part when there is nothing to mark', () => {
    expect(highlightParts('hello', [])).toEqual([{ text: 'hello', match: false }]);
    expect(highlightParts('', ['x'])).toEqual([]);
  });

  it('cuts a snippet around the first match with ellipses', () => {
    const text = `${'word '.repeat(60)}needle ${'tail '.repeat(60)}`;
    const parts = snippetParts(text, ['needle'], { length: 100, context: 20 })!;
    expect(parts[0]).toEqual({ text: '…', match: false });
    expect(parts[parts.length - 1]).toEqual({ text: '…', match: false });
    expect(parts.some((p) => p.match && p.text === 'needle')).toBe(true);
    expect(parts.map((p) => p.text).join('').length).toBeLessThan(120);
  });

  it('flattens line breaks and returns null when nothing matches', () => {
    expect(snippetParts('one\n\ntwo needle', ['needle'])!.map((p) => p.text).join('')).toBe('one two needle');
    expect(snippetParts('nothing here', ['needle'])).toBeNull();
    expect(snippetParts(null, ['x'])).toBeNull();
    expect(snippetParts('text', [])).toBeNull();
  });
});

describe('the search query', () => {
  it('needs something to search for and caps the length', () => {
    expect(searchQuerySchema.safeParse({ q: '' }).success).toBe(false);
    expect(searchQuerySchema.safeParse({ q: '   ' }).success).toBe(false);
    expect(searchQuerySchema.safeParse({}).success).toBe(false);
    expect(searchQuerySchema.safeParse({ q: 'x'.repeat(101) }).success).toBe(false);
    expect(searchQuerySchema.parse({ q: '  login ' }).q).toBe('login');
  });

  it('has a hard cap on the page size and a default', () => {
    expect(searchQuerySchema.parse({ q: 'a' }).pageSize).toBe(SEARCH_LIMITS.defaultPageSize);
    expect(searchQuerySchema.parse({ q: 'a', pageSize: '50' }).pageSize).toBe(50);
    expect(searchQuerySchema.safeParse({ q: 'a', pageSize: '51' }).success).toBe(false);
    expect(searchQuerySchema.safeParse({ q: 'a', pageSize: '0' }).success).toBe(false);
    expect(searchQuerySchema.safeParse({ q: 'a', page: '0' }).success).toBe(false);
  });

  it('accepts only the four kinds', () => {
    for (const kind of ['issues', 'projects', 'people', 'comments']) {
      expect(searchQuerySchema.safeParse({ q: 'a', kind }).success).toBe(true);
    }
    expect(searchQuerySchema.safeParse({ q: 'a', kind: 'users' }).success).toBe(false);
  });
});
