import type { Prisma } from '@prisma/client';
import {
  SEARCH_KINDS,
  SEARCH_LIMITS,
  can,
  highlightParts,
  issueKey,
  parseIssueKey,
  planTextMatch,
  snippetParts,
  type SearchCommentHit,
  type SearchGroup,
  type SearchIssueHit,
  type SearchJump,
  type SearchPersonHit,
  type SearchProjectHit,
  type SearchQuery,
  type SearchResponse,
  type TextMatch,
} from '@work/shared';
import { AppError } from '../../lib/errors';
import type { OrgContext } from '../../middleware/organization';
import * as issues from '../issues/issues.service';
import { resolveFilter } from '../issue-filter/issue-filter.service';
import * as projects from '../projects/projects.service';
import * as repo from './search.repository';

/**
 * Global search. A window onto what the caller can already see, never a way around it:
 *
 * - Every query starts from the same visibility the lists use (issues.visibleTo,
 *   projects.visibleTo), so something hidden is not in a result, not in a total and not in a
 *   count of anything. Totals are counted with the same where as the items.
 * - A typed key (current or old) is looked up with loadVisible, whose "not found" is the same
 *   answer for a key that does not exist and one the caller may not open.
 * - Matching text is returned as parts, never as HTML.
 */

// ---------- Paging across ranked groups ----------

/**
 * Results are ranked in groups (an exact match first, then the rest), each its own query. This
 * pages across them with exact totals and without loading more than one page: counts first, then
 * only the groups that overlap the requested window are fetched.
 */
type Segment<T> = {
  count: () => Promise<number>;
  fetch: (skip: number, take: number) => Promise<T[]>;
};

async function pageAcross<T>(
  segments: Segment<T>[],
  skip: number,
  take: number,
): Promise<{ items: T[]; total: number }> {
  const counts = await Promise.all(segments.map((s) => s.count()));
  const total = counts.reduce((a, b) => a + b, 0);
  const items: T[] = [];
  let offset = 0;
  for (const [i, segment] of segments.entries()) {
    const start = offset;
    const end = offset + counts[i]!;
    const from = Math.max(skip, start);
    const to = Math.min(skip + take, end);
    if (from < to) items.push(...(await segment.fetch(from - start, to - from)));
    offset = end;
  }
  return { items, total };
}

// ---------- Scope ----------

/** What an issue (or a comment's issue) must satisfy: visible, not merged away, project rule. */
function issueScope(ctx: OrgContext, q: SearchQuery, filterWhere: Prisma.IssueWhereInput | null) {
  const includeArchived = q.includeArchived === '1' || q.projectId !== undefined;
  const scope: Prisma.IssueWhereInput = {
    AND: [
      { organizationId: ctx.organization.id },
      issues.visibleTo(ctx),
      // A merged issue lives on in the one it was merged into.
      { mergedIntoId: null },
      ...(q.projectId ? [{ projectId: q.projectId }] : []),
      ...(includeArchived ? [] : [{ project: { archivedAt: null } }]),
      ...(filterWhere ? [filterWhere] : []),
    ],
  };
  return scope;
}

// ---------- Kinds ----------

async function searchIssues(
  ctx: OrgContext,
  q: SearchQuery,
  match: TextMatch | null,
  filterWhere: Prisma.IssueWhereInput | null,
  skip: number,
  take: number,
): Promise<SearchGroup<SearchIssueHit>> {
  const scope = issueScope(ctx, q, filterWhere);
  const keyed = parseIssueKey(q.q);

  // The best answers first: the issue with the typed key (current or old), then an identical title.
  const keyIds = keyed
    ? await repo.idsOfIssues(
        {
          AND: [
            scope,
            {
              OR: [
                { number: keyed.number, project: { key: keyed.projectKey } },
                { aliases: { some: { projectKey: keyed.projectKey, number: keyed.number } } },
              ],
            },
          ],
        },
        5,
      )
    : [];
  const titleIds = await repo.idsOfIssues({ AND: [scope, { title: { equals: q.q } }] }, 20);
  const pinned = [...new Set([...keyIds, ...titleIds])];
  const notPinned: Prisma.IssueWhereInput = { id: { notIn: pinned } };

  const segments: Segment<{ row: repo.IssueHitRow; exact: 'key' | 'title' | null }>[] = [
    {
      count: async () => pinned.length,
      fetch: async (from, n) => {
        const ids = pinned.slice(from, from + n);
        const rows = new Map((await repo.findIssuesByIds(ctx.organization.id, ids)).map((r) => [r.id, r]));
        return ids.flatMap((id) => {
          const row = rows.get(id);
          return row ? [{ row, exact: keyIds.includes(id) ? ('key' as const) : ('title' as const) }] : [];
        });
      },
    },
  ];
  if (match) {
    const inTitle = repo.titleMatch(match);
    const inDescription = repo.descriptionMatch(match);
    const titleWhere: Prisma.IssueWhereInput = { AND: [scope, inTitle, notPinned] };
    // Words in the description only come after those in the title.
    const descriptionWhere: Prisma.IssueWhereInput = {
      AND: [scope, inDescription, { NOT: inTitle }, notPinned],
    };
    for (const where of [titleWhere, descriptionWhere]) {
      segments.push({
        count: () => repo.countIssues(where),
        fetch: async (from, n) => (await repo.findIssues(where, from, n)).map((row) => ({ row, exact: null })),
      });
    }
  }

  const { items, total } = await pageAcross(segments, skip, take);
  const terms = match?.terms ?? [];
  return {
    total,
    items: items.map(({ row, exact }) => ({
      id: row.id,
      key: issueKey(row.project.key, row.number),
      title: highlightParts(row.title, terms),
      snippet: snippetParts(row.description, terms),
      project: row.project,
      status: row.status,
      priority: row.priority,
      assignee: row.assignee ? { id: row.assignee.id, name: row.assignee.user.name } : null,
      updatedAt: row.updatedAt.toISOString(),
      exact,
    })),
  };
}

async function searchComments(
  ctx: OrgContext,
  q: SearchQuery,
  match: TextMatch | null,
  filterWhere: Prisma.IssueWhereInput | null,
  skip: number,
  take: number,
): Promise<SearchGroup<SearchCommentHit>> {
  if (!match) return { total: 0, items: [] };
  const where: Prisma.CommentWhereInput = {
    AND: [
      { organizationId: ctx.organization.id },
      // A deleted comment never appears, whatever its issue.
      { deletedAt: null },
      repo.commentMatch(match),
      { issue: issueScope(ctx, q, filterWhere) },
    ],
  };
  const [total, rows] = await Promise.all([repo.countComments(where), repo.findComments(where, skip, take)]);
  return {
    total,
    items: rows.flatMap((r) => {
      const snippet = snippetParts(r.bodyText, match.terms);
      if (!snippet) return [];
      return [
        {
          id: r.id,
          issue: { id: r.issue.id, key: issueKey(r.issue.project.key, r.issue.number), title: r.issue.title },
          author: r.author ? { id: r.author.id, name: r.author.user.name } : null,
          snippet,
          createdAt: r.createdAt.toISOString(),
        },
      ];
    }),
  };
}

async function searchProjects(
  ctx: OrgContext,
  q: SearchQuery,
  match: TextMatch | null,
  skip: number,
  take: number,
): Promise<SearchGroup<SearchProjectHit>> {
  if (!match) return { total: 0, items: [] };
  const base: Prisma.ProjectWhereInput = {
    AND: [
      { organizationId: ctx.organization.id },
      projects.visibleTo(ctx),
      ...(q.includeArchived === '1' ? [] : [{ archivedAt: null }]),
      ...match.terms.map((t) => ({ OR: [{ key: { contains: t } }, { name: { contains: t } }] })),
    ],
  };
  // A project whose key or name is exactly what was typed comes first.
  const exact: Prisma.ProjectWhereInput = { OR: [{ key: { equals: q.q } }, { name: { equals: q.q } }] };
  const exactWhere: Prisma.ProjectWhereInput = { AND: [base, exact] };
  const restWhere: Prisma.ProjectWhereInput = { AND: [base, { NOT: exact }] };
  const segments = [exactWhere, restWhere].map(
    (where): Segment<repo.ProjectHitRow> => ({
      count: () => repo.countProjects(where),
      fetch: (from, n) => repo.findProjects(where, from, n),
    }),
  );
  const { items, total } = await pageAcross(segments, skip, take);
  return {
    total,
    items: items.map((r) => ({
      id: r.id,
      key: r.key,
      name: highlightParts(r.name, match.terms),
      archived: r.archivedAt !== null,
    })),
  };
}

async function searchPeople(
  ctx: OrgContext,
  q: SearchQuery,
  match: TextMatch | null,
  skip: number,
  take: number,
): Promise<SearchGroup<SearchPersonHit>> {
  if (!match) return { total: 0, items: [] };
  // Emails are searchable, and shown, only to people who may manage members (as in the people list).
  const showEmail = can(ctx.membership.role, 'members.manage');
  const base: Prisma.OrganizationMemberWhereInput = {
    AND: [
      { organizationId: ctx.organization.id },
      ...match.terms.map((t) => ({
        OR: [
          { user: { name: { contains: t } } },
          { profile: { designation: { contains: t } } },
          { skills: { some: { name: { contains: t } } } },
          ...(showEmail ? [{ user: { email: { contains: t } } }] : []),
        ],
      })),
    ],
  };
  // Someone whose name is exactly what was typed comes first.
  const exact: Prisma.OrganizationMemberWhereInput = { user: { name: { equals: q.q } } };
  const exactWhere: Prisma.OrganizationMemberWhereInput = { AND: [base, exact] };
  const restWhere: Prisma.OrganizationMemberWhereInput = { AND: [base, { NOT: exact }] };
  const segments = [exactWhere, restWhere].map(
    (where): Segment<repo.PersonHitRow> => ({
      count: () => repo.countPeople(where),
      fetch: (from, n) => repo.findPeople(where, from, n),
    }),
  );
  const { items, total } = await pageAcross(segments, skip, take);
  return {
    total,
    items: items.map((r) => ({
      id: r.id,
      name: highlightParts(r.user.name, match.terms),
      designation: r.profile?.designation ?? null,
      email: showEmail ? r.user.email : null,
    })),
  };
}

// ---------- Jump ----------

/**
 * A typed issue key goes straight to its issue, including a key the issue had before it was moved.
 * Uses the same lookup as opening an issue, so a hidden issue and a missing one both give null.
 */
async function jumpTo(ctx: OrgContext, text: string): Promise<SearchJump | null> {
  const keyed = parseIssueKey(text.trim());
  if (!keyed) return null;
  try {
    const row = await issues.loadVisible(ctx, text.trim());
    return {
      id: row.id,
      key: issueKey(row.project.key, row.number),
      title: row.title,
      matchedKey: issueKey(keyed.projectKey, keyed.number),
    };
  } catch (err) {
    if (err instanceof AppError && err.status === 404) return null;
    throw err;
  }
}

// ---------- Entry point ----------

export async function search(ctx: OrgContext, q: SearchQuery): Promise<SearchResponse> {
  const kinds = q.kind ? [q.kind] : [...SEARCH_KINDS];
  const preview = q.kind === undefined;
  const take = preview ? SEARCH_LIMITS.previewSize : q.pageSize;
  const skip = preview ? 0 : (q.page - 1) * q.pageSize;
  const match = planTextMatch(q.q);

  // A bad filter is a 400 whatever kind was asked for, so the answer never depends on the data.
  const filterWhere = await resolveFilter(ctx, q.filter);

  const [jump, issuesGroup, projectsGroup, peopleGroup, commentsGroup] = await Promise.all([
    jumpTo(ctx, q.q),
    kinds.includes('issues') ? searchIssues(ctx, q, match, filterWhere, skip, take) : undefined,
    kinds.includes('projects') ? searchProjects(ctx, q, match, skip, take) : undefined,
    kinds.includes('people') ? searchPeople(ctx, q, match, skip, take) : undefined,
    kinds.includes('comments') ? searchComments(ctx, q, match, filterWhere, skip, take) : undefined,
  ]);

  return {
    query: q.q,
    page: preview ? 1 : q.page,
    pageSize: take,
    jump,
    ...(issuesGroup ? { issues: issuesGroup } : {}),
    ...(projectsGroup ? { projects: projectsGroup } : {}),
    ...(peopleGroup ? { people: peopleGroup } : {}),
    ...(commentsGroup ? { comments: commentsGroup } : {}),
  };
}
