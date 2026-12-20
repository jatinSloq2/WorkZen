import type { Prisma } from '@prisma/client';
import {
  isEmptyFilter,
  parseFilterJson,
  parseIssueKey,
  todayIn,
  validateFilterTree,
  type FilterProblem,
  type IssueFilteredListQuery,
} from '@work/shared';
import { AppError } from '../../lib/errors';
import { pageOf, skipTake } from '../../lib/pagination';
import type { OrgContext } from '../../middleware/organization';
import * as customFields from '../custom-fields/custom-fields.service';
import * as repo from '../issues/issues.repository';
import * as issues from '../issues/issues.service';
import { openBlockerIssueIds } from '../workflows/workflows.blocked';
import { compileFilter } from './issue-filter.compiler';
import * as filterRepo from './issue-filter.repository';

/**
 * An invalid filter is a 400, with one message per problem keyed by where it is in the tree
 * ("filter.children.1.operator"), so a screen can mark the condition. The messages never depend
 * on whether an id exists, so they cannot be used to probe for hidden items.
 */
export function invalidFilter(problems: FilterProblem[]): AppError {
  const errors: Record<string, string[]> = {};
  for (const p of problems) {
    const key = p.path === '' ? 'filter' : `filter.${p.path}`;
    (errors[key] ??= []).push(p.message);
  }
  return new AppError(400, 'INVALID_FILTER', problems[0]?.message ?? 'The filter is not valid', errors);
}

/**
 * Reads, checks and compiles a filter parameter for this workspace. Returns null when there is
 * nothing to filter by. Everything wrong with the filter answers 400. The result must always be
 * combined with the caller's visibility, never used on its own.
 */
export async function resolveFilter(ctx: OrgContext, raw: unknown): Promise<Prisma.IssueWhereInput | null> {
  const parsed = parseFilterJson(raw);
  if (!parsed.ok) throw invalidFilter(parsed.problems);
  if (isEmptyFilter(parsed.tree)) return null;

  const custom = await filterRepo.customFieldMap(ctx.organization.id);
  const problems = validateFilterTree(parsed.tree, custom);
  if (problems.length > 0) throw invalidFilter(problems);

  return compileFilter(
    parsed.tree,
    {
      me: ctx.membership.id,
      today: todayIn(ctx.organization.timezone),
      timezone: ctx.organization.timezone,
    },
    custom,
  );
}

function orderFor(query: IssueFilteredListQuery): Prisma.IssueOrderByWithRelationInput[] {
  const { sort, order } = query;
  if (sort === 'created') return [{ createdAt: order }, { id: 'asc' }];
  if (sort === 'due') return [{ dueDate: order }, { updatedAt: 'desc' }, { id: 'asc' }];
  if (sort === 'priority') return [{ priority: order }, { updatedAt: 'desc' }, { id: 'asc' }];
  if (sort === 'title') return [{ title: order }, { id: 'asc' }];
  if (sort === 'key') return [{ project: { key: order } }, { number: order }, { id: 'asc' }];
  return [{ updatedAt: order }, { id: 'asc' }];
}

/**
 * The issue list with a filter tree. It returns exactly what `GET /issues` returns, with the
 * list's own parameters (q, status, assignee, sort, ...) still applied, and the tree on top.
 * Both are combined with visibility, so a filter can only narrow what the person may see.
 *
 * The where for the plain parameters mirrors issues.service.list on purpose, so the existing list
 * code stays untouched (Phase 11A). tests/issue-filter.test.ts checks the two agree.
 */
export async function list(ctx: OrgContext, query: IssueFilteredListQuery) {
  const { organization, membership } = ctx;
  const today = todayIn(organization.timezone);
  const me = (v: string) => (v === 'me' ? membership.id : v);
  const keyed = query.q ? parseIssueKey(query.q) : null;
  const [customFilters, filterWhere] = await Promise.all([
    customFields.filtersFor(organization.id, query.cf ?? []),
    resolveFilter(ctx, query.filter),
  ]);
  const dayStart = new Date(`${today}T00:00:00.000Z`);

  const where: Prisma.IssueWhereInput = {
    AND: [
      { organizationId: organization.id },
      issues.visibleTo(ctx),
      { mergedIntoId: null },
      query.projectId ? { projectId: query.projectId } : { project: { archivedAt: null } },
      ...(query.q
        ? [
            {
              OR: [
                { title: { contains: query.q } },
                ...(keyed ? [{ number: keyed.number, project: { key: keyed.projectKey } }] : []),
              ],
            },
          ]
        : []),
      ...(query.statusId ? [{ statusId: query.statusId }] : []),
      ...(query.category ? [{ status: { category: query.category } }] : []),
      ...(query.typeId ? [{ typeId: query.typeId }] : []),
      ...(query.priority ? [{ priority: query.priority }] : []),
      ...(query.assignee
        ? [{ assigneeId: query.assignee === 'none' ? null : me(query.assignee) }]
        : []),
      ...(query.reporter ? [{ reporterId: me(query.reporter) }] : []),
      ...(query.labelId ? [{ labels: { some: { labelId: query.labelId } } }] : []),
      ...(query.state === 'open' ? [{ status: { category: { not: 'done' as const } } }] : []),
      ...(query.state === 'closed' ? [{ status: { category: 'done' as const } }] : []),
      ...(query.overdue === '1'
        ? [{ dueDate: { lt: dayStart }, status: { category: { not: 'done' as const } } }]
        : []),
      ...(query.topLevel === '1' ? [{ parentId: null }] : []),
      ...(query.parentId ? [{ parentId: query.parentId }] : []),
      ...(query.epicId
        ? [{ OR: [{ parentId: query.epicId }, { parent: { parentId: query.epicId } }] }]
        : []),
      ...customFilters,
      // The tree goes last and on top of everything above, visibility included.
      ...(filterWhere ? [filterWhere] : []),
    ],
  };

  const { rows, total } = await repo.listIssues(where, orderFor(query), skipTake(query.page, query.pageSize));
  const [done, values, blocked] = await Promise.all([
    repo.doneSubtasks(rows.filter((r) => r._count.subtasks > 0).map((r) => r.id)),
    customFields.valuesFor(
      organization.id,
      rows.map((r) => ({ id: r.id, projectId: r.projectId })),
    ),
    // One lookup for the page; `rows` already respect visibility.
    openBlockerIssueIds(
      organization.id,
      rows.map((r) => r.id),
    ),
  ]);
  return pageOf(
    rows.map((r) => issues.toSummary(r, today, done.get(r.id) ?? 0, values.get(r.id), blocked)),
    total,
    query.page,
    query.pageSize,
  );
}
