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
    description:
      'Comparing Jira alternatives for a small team: what to test, when to stay with Jira and how to trial a new tool safely.',
    updated: '2026-12-25',
    primaryKeyword: 'Jira alternatives for small teams',
    related: ['how-to-choose-project-management-software', 'kanban-vs-scrum'],
  },
  'how-to-choose-project-management-software': {
    description:
      'A checklist for choosing project management software: test real workflows, count the full cost and decide with your team.',
    updated: '2026-12-25',
    primaryKeyword: 'how to choose project management software',
    related: ['jira-alternatives-for-small-teams', 'kanban-vs-scrum'],
  },
  'kanban-vs-scrum': {
    primaryKeyword: 'Kanban vs Scrum',
    description:
      'Kanban vs Scrum in plain language: how each works, an example of both, what to measure and how to choose for your team.',
    updated: '2026-12-25',
  },
  'ownership-without-micromanaging': {
    description:
      'How to give clear task ownership without micromanaging: agree the outcome, set check-ins and treat blockers as requests.',
  },
  'a-weekly-review-that-works': {
    description:
      'A thirty minute weekly review agenda for teams: what to prepare, what to discuss and how to finish with clear decisions.',
  },
  'seeing-overload-early': {
    description:
      'How to spot an overloaded teammate early: the warning signs, how to count real capacity and what to change.',
  },
  'how-to-write-a-task-brief': {
    description:
      'How to write a task brief in five lines: goal, owner, due date, done criteria and dependencies, with a worked example.',
  },
  'bug-triage-process': {
    description:
      'A simple bug triage process: what to collect, severity versus priority, who triages and how to keep the queue honest.',
  },
};
