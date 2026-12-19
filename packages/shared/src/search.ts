import { z } from 'zod';
import type { IssuePriority, StatusCategory } from './issues';

/**
 * Global search (Phase 11A): the vocabulary, the query schema, how a typed query becomes search
 * terms, how matching text is marked, and what the API returns. Pure: no database here.
 *
 * Matching text is returned as parts ({ text, match }) and never as HTML, so a result can only
 * ever be shown as text.
 */

export const SEARCH_KINDS = ['issues', 'projects', 'people', 'comments'] as const;
export type SearchKind = (typeof SEARCH_KINDS)[number];
export const SEARCH_KIND_LABELS: Record<SearchKind, string> = {
  issues: 'Issues',
  projects: 'Projects',
  people: 'People',
  comments: 'Comments',
};

export const SEARCH_LIMITS = {
  maxQueryChars: 100,
  /** Terms taken from one query. The rest are ignored. */
  maxTerms: 8,
  maxTermChars: 40,
  /** How many of each kind the "all" view shows. */
  previewSize: 5,
  defaultPageSize: 20,
  /** A hard cap on one page of one kind. */
  maxPageSize: 50,
} as const;

export const searchQuerySchema = z.object({
  q: z
    .string({ required_error: 'Type something to search for' })
    .trim()
    .min(1, 'Type something to search for')
    .max(SEARCH_LIMITS.maxQueryChars, `Use at most ${SEARCH_LIMITS.maxQueryChars} characters`),
  /** One kind, paged. Left out, every kind shows its first few results. */
  kind: z.enum(SEARCH_KINDS).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce
    .number()
    .int()
    .min(1)
    .max(SEARCH_LIMITS.maxPageSize)
    .default(SEARCH_LIMITS.defaultPageSize),
  /** Only this project (issues and comments). Choosing a project includes it even if archived. */
  projectId: z.string().uuid().optional(),
  includeArchived: z.enum(['1', '0']).optional(),
  /** An issue filter tree as JSON (see filter.ts). Checked by the API, which answers 400. */
  filter: z.unknown().optional(),
});
export type SearchQuery = z.output<typeof searchQuerySchema>;

// ---------- Terms ----------

/** The words InnoDB leaves out of a full-text index. A query made only of these must not use it. */
export const FULLTEXT_STOPWORDS: ReadonlySet<string> = new Set([
  'a', 'about', 'an', 'are', 'as', 'at', 'be', 'by', 'com', 'de', 'en', 'for', 'from', 'how', 'i',
  'in', 'is', 'it', 'la', 'of', 'on', 'or', 'that', 'the', 'this', 'to', 'was', 'what', 'when',
  'where', 'who', 'will', 'with', 'und', 'www',
]);
/** InnoDB does not index words shorter than this (innodb_ft_min_token_size). */
export const FULLTEXT_MIN_TERM = 3;

/**
 * The words of a typed query: letters, digits and underscores, lower case, without duplicates.
 * Everything else (quotes, operators, punctuation) is dropped, so what reaches the database is
 * only words and can never be a search operator.
 */
export function searchTerms(q: string): string[] {
  const words = q.normalize('NFKC').match(/[\p{L}\p{N}_]+/gu) ?? [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const w of words) {
    const t = w.toLowerCase().slice(0, SEARCH_LIMITS.maxTermChars);
    if (!seen.has(t)) {
      seen.add(t);
      out.push(t);
    }
    if (out.length === SEARCH_LIMITS.maxTerms) break;
  }
  return out;
}

export type TextMatch =
  | { mode: 'fulltext'; terms: string[]; boolean: string }
  | { mode: 'like'; terms: string[] };

/**
 * Decides how to match text. Full-text needs words of at least three letters that are not
 * stop words; anything shorter or common falls back to a substring match, which is slower but
 * finds what the index cannot. Returns null when the query has no words at all.
 */
export function planTextMatch(q: string): TextMatch | null {
  const terms = searchTerms(q);
  if (terms.length === 0) return null;
  const real = terms.filter((t) => !FULLTEXT_STOPWORDS.has(t));
  if (real.length === 0 || real.some((t) => t.length < FULLTEXT_MIN_TERM)) {
    return { mode: 'like', terms };
  }
  // Every word must be present, each as a prefix, so "logi" finds "login".
  return { mode: 'fulltext', terms: real, boolean: real.map((t) => `+${t}*`).join(' ') };
}

// ---------- Highlighting ----------

export type TextPart = { text: string; match: boolean };

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Splits `text` into parts, marking the pieces that match a term. Never produces markup. */
export function highlightParts(text: string, terms: readonly string[]): TextPart[] {
  if (text === '') return [];
  const usable = terms.filter((t) => t.length > 0);
  if (usable.length === 0) return [{ text, match: false }];
  const re = new RegExp(usable.map(escapeRegExp).join('|'), 'giu');
  const parts: TextPart[] = [];
  let last = 0;
  for (const m of text.matchAll(re)) {
    const at = m.index ?? 0;
    if (m[0] === '') continue;
    if (at > last) parts.push({ text: text.slice(last, at), match: false });
    parts.push({ text: m[0], match: true });
    last = at + m[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last), match: false });
  return parts;
}

/**
 * A short piece of a longer text around its first match, with the match marked, for a result's
 * description or a comment. Returns null when nothing matches. Line breaks become spaces.
 */
export function snippetParts(
  text: string | null | undefined,
  terms: readonly string[],
  { length = 180, context = 50 }: { length?: number; context?: number } = {},
): TextPart[] | null {
  if (!text) return null;
  const flat = text.replace(/\s+/g, ' ').trim();
  const usable = terms.filter((t) => t.length > 0);
  if (flat === '' || usable.length === 0) return null;
  const re = new RegExp(usable.map(escapeRegExp).join('|'), 'iu');
  const first = re.exec(flat);
  if (!first) return null;
  const start = Math.max(0, first.index - context);
  const end = Math.min(flat.length, start + length);
  const parts = highlightParts(flat.slice(start, end), usable);
  if (start > 0) parts.unshift({ text: '…', match: false });
  if (end < flat.length) parts.push({ text: '…', match: false });
  return parts;
}

// ---------- Results ----------

export type SearchIssueHit = {
  id: string;
  /** The current key, e.g. WEB-12, even when the issue was found by an old one. */
  key: string;
  title: TextPart[];
  snippet: TextPart[] | null;
  project: { id: string; key: string; name: string };
  status: { name: string; category: StatusCategory };
  priority: IssuePriority;
  assignee: { id: string; name: string } | null;
  updatedAt: string;
  /** Why this result is at the top, when it is: the typed key, or an identical title. */
  exact: 'key' | 'title' | null;
};

export type SearchProjectHit = {
  id: string;
  key: string;
  name: TextPart[];
  archived: boolean;
};

export type SearchPersonHit = {
  id: string;
  name: TextPart[];
  designation: string | null;
  /** Only for people who may manage members. Everyone else gets null, and cannot search by it. */
  email: string | null;
};

export type SearchCommentHit = {
  id: string;
  issue: { id: string; key: string; title: string };
  author: { id: string; name: string } | null;
  snippet: TextPart[];
  createdAt: string;
};

export type SearchGroup<T> = { total: number; items: T[] };

/** A typed issue key (current or old) that leads straight to an issue the caller can see. */
export type SearchJump = { id: string; key: string; title: string; matchedKey: string };

export type SearchResponse = {
  query: string;
  page: number;
  pageSize: number;
  jump: SearchJump | null;
  /** Present for the kinds that were asked for: all four, or just `kind`. */
  issues?: SearchGroup<SearchIssueHit>;
  projects?: SearchGroup<SearchProjectHit>;
  people?: SearchGroup<SearchPersonHit>;
  comments?: SearchGroup<SearchCommentHit>;
};
