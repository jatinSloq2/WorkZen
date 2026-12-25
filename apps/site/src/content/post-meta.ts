/**
 * Optional publishing settings per article, keyed by the slug in library.ts.
 * An article with no entry here is published and indexable.
 * Only fill in dates and names that are true.
 */
export type PostMeta = {
  status?: 'draft' | 'published';
  noindex?: boolean;
  seoTitle?: string;
  description?: string;
  primaryKeyword?: string;
  secondaryKeywords?: string[];
  tags?: string[];
  author?: string;
  reviewer?: string;
  /** ISO date, for example 2027-01-15 */
  published?: string;
  updated?: string;
  /** Used for social sharing and structured data. File goes in public/. */
  cover?: { src: string; alt: string };
  /** Only when the original article lives at another address. */
  canonical?: string;
  /** Slugs shown first under "Keep reading". */
  related?: string[];
};

export const postMeta: Record<string, PostMeta> = {
  'jira-alternatives-for-small-teams': {
    primaryKeyword: 'Jira alternatives for small teams',
    related: ['how-to-choose-project-management-software', 'kanban-vs-scrum'],
  },
  'how-to-choose-project-management-software': {
    primaryKeyword: 'how to choose project management software',
    related: ['jira-alternatives-for-small-teams', 'kanban-vs-scrum'],
  },
  'kanban-vs-scrum': { primaryKeyword: 'Kanban vs Scrum' },
};
