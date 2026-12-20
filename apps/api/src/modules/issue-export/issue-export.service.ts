import type { Response } from 'express';
import type { Prisma } from '@prisma/client';
import {
  ISSUE_EXPORT_MAX_ROWS,
  can,
  countFilterConditions,
  isEmptyFilter,
  issueKey,
  parseFilterJson,
  parseIssueKey,
  plainText,
  serializeFilter,
  type FilterCondition,
  type IssueExportQuery,
} from '@work/shared';
import { csvRow } from '../../lib/csv';
import { AppError } from '../../lib/errors';
import { logger } from '../../lib/logger';
import { prisma } from '../../lib/prisma';
import type { OrgContext } from '../../middleware/organization';
import * as audit from '../audit/audit.service';
import { readDoc } from '../comments/comments.service';
import * as customFields from '../custom-fields/custom-fields.service';
import { resolveFilter } from '../issue-filter/issue-filter.service';
import { dateOnly, visibleTo } from '../issues/issues.service';
import * as projectsRepo from '../projects/projects.repository';
import * as repo from './issue-export.repository';

/** The limits, as values a test can lower. Production never changes them. */
export const exportLimits = { maxRows: ISSUE_EXPORT_MAX_ROWS, batchSize: 1000 };
const BOM = '\uFEFF'; // so Excel reads the file as UTF-8 and keeps accents and non-Latin names

const FIXED = [
  'Key',
  'Project',
  'Type',
  'Title',
  'Status',
  'Priority',
  'Assignee',
  'Assignee email', // only for people who may manage members, like everywhere else
  'Reporter',
  'Reviewer',
  'Labels',
  'Parent',
  'Start date',
  'Due date',
  'Estimate (hours)',
  'Created (UTC)',
  'Updated (UTC)',
  'Description',
] as const;

/**
 * The list's plain parameters (status, assignee, label, ...) written as filter conditions, so the
 * 11A compiler is the only place a filter rule is turned into a where clause. They mean exactly
 * what they mean in the list: each one narrows, and they are all ANDed with each other, with the
 * `filter` tree and with visibility. `q` (title or issue key) and `cf` are not here: they have
 * no tree form, and the list builds them from the same shared pieces used below.
 */
export function plainConditions(query: IssueExportQuery): FilterCondition[] {
  const cond = (field: string, operator: string, value?: unknown): FilterCondition => ({
    type: 'condition',
    field,
    operator,
    ...(value === undefined ? {} : { value }),
  });
  return [
    ...(query.statusId ? [cond('status', 'is_any_of', [query.statusId])] : []),
    ...(query.category ? [cond('statusCategory', 'is_any_of', [query.category])] : []),
    ...(query.typeId ? [cond('type', 'is_any_of', [query.typeId])] : []),
    ...(query.priority ? [cond('priority', 'is_any_of', [query.priority])] : []),
    ...(query.assignee
      ? [
          query.assignee === 'none'
            ? cond('assignee', 'is_empty')
            : cond('assignee', 'is_any_of', [query.assignee]),
        ]
      : []),
    ...(query.reporter ? [cond('reporter', 'is_any_of', [query.reporter])] : []),
    ...(query.labelId ? [cond('labels', 'has_any', [query.labelId])] : []),
    ...(query.state === 'open' ? [cond('statusCategory', 'is_none_of', ['done'])] : []),
    ...(query.state === 'closed' ? [cond('statusCategory', 'is_any_of', ['done'])] : []),
    ...(query.overdue === '1' ? [cond('dueDate', 'overdue')] : []),
    ...(query.topLevel === '1' ? [cond('parent', 'is_empty')] : []),
    ...(query.parentId ? [cond('parent', 'is_any_of', [query.parentId])] : []),
    ...(query.epicId ? [cond('epic', 'is_any_of', [query.epicId])] : []),
  ];
}

/**
 * What the export contains: what the person may see (`visibleTo`, the list's own helper), merged
 * issues out, archived projects only when asked for by id, then the filters. Every filter, the
 * plain parameters and the `filter` tree alike, goes through `resolveFilter` of the issue-filter
 * module (the list's own reading, checking and compiling), so a bad tree answers exactly as it
 * does for the list, and the file holds the same issues the list shows for the same filter.
 * The filters can only narrow what visibility allows.
 */
async function exportWhere(ctx: OrgContext, query: IssueExportQuery, snapshot: Date) {
  const { organization } = ctx;
  const keyed = query.q ? parseIssueKey(query.q) : null;
  const [customFilters, plain, advanced] = await Promise.all([
    customFields.filtersFor(organization.id, query.cf ?? []),
    resolveFilter(ctx, serializeFilter({ type: 'group', op: 'and', children: plainConditions(query) })),
    resolveFilter(ctx, query.filter),
  ]);

  const where: Prisma.IssueWhereInput = {
    AND: [
      { organizationId: organization.id },
      visibleTo(ctx),
      { mergedIntoId: null },
      query.projectId ? { projectId: query.projectId } : { project: { archivedAt: null } },
      // Rows created after the export began are not part of it, so the count stays exact.
      { createdAt: { lte: snapshot } },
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
      ...customFilters,
      ...(plain ? [plain] : []),
      ...(advanced ? [advanced] : []),
    ],
  };
  return where;
}

/** Most characters of a filter tree the audit entry keeps; a longer one is summarised. */
const AUDIT_FILTER_CHARS = 2_000;

/** The filters for the log: the parameters that were set, and the tree (or a summary of a big one). Never content. */
function filtersForLog(query: IssueExportQuery) {
  const { filter, ...plain } = query;
  const entries: [string, unknown][] = Object.entries(plain).filter(([, v]) => v !== undefined && v !== '');
  const parsed = parseFilterJson(filter);
  if (parsed.ok && !isEmptyFilter(parsed.tree)) {
    const text = JSON.stringify(parsed.tree);
    entries.push([
      'filter',
      text.length <= AUDIT_FILTER_CHARS
        ? parsed.tree
        : { omitted: true, conditions: countFilterConditions(parsed.tree), characters: text.length },
    ]);
  }
  return Object.fromEntries(entries);
}

/** The description as plain text. Today it is a text column; a rich-text document is flattened. */
function descriptionText(raw: string | null): string {
  if (!raw) return '';
  if (raw.startsWith('{"type":"doc"')) return plainText(readDoc(raw));
  return raw;
}

const nameOf = (p: { user: { name: string } } | null) => p?.user.name ?? '';

/** Columns for the custom fields that apply to what is being exported, and only ones the person may see. */
async function fieldColumns(ctx: OrgContext, projectId: string | undefined) {
  const { fields } = projectId
    ? await customFields.listForProject(ctx, projectId)
    : await customFields.list(ctx, { state: 'active' });
  const taken = new Set(FIXED.map((h) => h.toLowerCase()));
  return fields.map((f) => {
    // A field named like a fixed column still gets its own, clearly marked, column.
    const name = taken.has(f.name.toLowerCase()) ? `${f.name} (custom field)` : f.name;
    taken.add(name.toLowerCase());
    return { id: f.id, header: name };
  });
}

/**
 * Streams the issues the caller may see as CSV, oldest first, at most `exportLimits.maxRows`
 * rows. Rows are read and written in batches, so memory stays flat. Every cell goes through
 * `csvCell` (via `csvRow`), which defuses spreadsheet formulas. When more rows match than the
 * cap, the response says so in `X-Export-Truncated` and in a closing line of the file.
 *
 * Everything that can fail on bad input (an unknown project, a bad custom-field filter, a bad filter tree) is
 * checked before the first byte, so those are ordinary error responses. The export is logged
 * before it starts, with the count and the filters and never the content.
 */
export async function streamCsv(ctx: OrgContext, query: IssueExportQuery, res: Response) {
  const { organization, membership, user } = ctx;
  const startedAt = new Date();

  let projectKey: string | null = null;
  if (query.projectId) {
    const project = await projectsRepo.findVisible(
      organization.id,
      query.projectId,
      projectsRepo.visibleProjects(membership.role, membership.id),
    );
    // A private project the caller cannot open looks exactly like one that does not exist.
    if (!project) throw new AppError(404, 'PROJECT_NOT_FOUND', 'Project not found');
    projectKey = project.key;
  }

  const showEmail = can(membership.role, 'members.manage');
  const where = await exportWhere(ctx, query, startedAt);
  const columns = await fieldColumns(ctx, query.projectId);
  const header = [
    ...FIXED.filter((h) => showEmail || h !== 'Assignee email'),
    ...columns.map((c) => c.header),
  ];

  const total = await repo.countIssues(where);
  const max = exportLimits.maxRows;
  const limit = Math.min(total, max);
  const truncated = total > max;

  await prisma.$transaction((tx) =>
    audit.record(tx, {
      organizationId: organization.id,
      actorId: user.id,
      action: 'issues.exported',
      resourceType: 'organization',
      resourceId: organization.id,
      metadata: {
        rows: limit,
        total,
        truncated,
        filters: filtersForLog(query),
      },
    }),
  );

  const stamp = startedAt.toISOString().slice(0, 10);
  res.status(200).set({
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="issues-${organization.slug}${
      projectKey ? `-${projectKey}` : ''
    }-${stamp}.csv"`,
    'Cache-Control': 'no-store',
    'X-Export-Rows': String(limit),
    'X-Export-Total': String(total),
    'X-Export-Truncated': String(truncated),
    'Access-Control-Expose-Headers': 'X-Export-Rows, X-Export-Total, X-Export-Truncated',
  });

  let closed = false;
  res.on('close', () => {
    closed = true;
  });
  // Waits for the socket to drain, or for the client to leave (then 'drain' would never come).
  const write = async (chunk: string) => {
    if (res.write(chunk) || closed) return;
    await new Promise<void>((resolve) => {
      res.once('drain', resolve);
      res.once('close', resolve);
    });
  };

  type Labels = Map<string, Record<string, { label: string }>>;
  const cells = (row: repo.ExportRow, values: Labels) => [
    issueKey(row.project.key, row.number),
    row.project.name,
    row.type.name,
    row.title,
    row.status.name,
    row.priority,
    nameOf(row.assignee),
    ...(showEmail ? [row.assignee?.user.email ?? ''] : []),
    nameOf(row.reporter),
    nameOf(row.reviewer),
    row.labels
      .map((l) => l.label.name)
      .sort((a, b) => a.localeCompare(b))
      .join(', '),
    row.parent ? issueKey(row.project.key, row.parent.number) : '',
    dateOnly(row.startDate) ?? '',
    dateOnly(row.dueDate) ?? '',
    row.estimateHours === null ? '' : row.estimateHours.toNumber(),
    row.createdAt.toISOString(),
    row.updatedAt.toISOString(),
    descriptionText(row.description),
    ...columns.map((c) => values.get(row.id)?.[c.id]?.label ?? ''),
  ];

  try {
    await write(BOM + csvRow(header));
    let cursor: { createdAt: Date; id: string } | null = null;
    let sent = 0;
    while (sent < limit && !closed) {
      const batch = await repo.issueBatch(where, cursor, Math.min(exportLimits.batchSize, limit - sent));
      if (batch.length === 0) break;
      const values =
        columns.length > 0
          ? await customFields.valuesFor(
              organization.id,
              batch.map((r) => ({ id: r.id, projectId: r.projectId })),
            )
          : (new Map() as Labels);
      await write(batch.map((row) => csvRow(cells(row, values))).join(''));
      sent += batch.length;
      const last = batch[batch.length - 1]!;
      cursor = { createdAt: last.createdAt, id: last.id };
    }
    if (truncated && !closed) {
      await write(
        csvRow([
          `Export truncated: only the first ${max} of ${total} issues are included. Narrow the filters to export the rest.`,
        ]),
      );
    }
    res.end();
  } catch (err) {
    // Headers are out, so an error page is impossible. Cut the connection so the download fails
    // instead of looking like a complete file.
    logger.error({ err }, 'Issue export failed part-way');
    res.destroy();
  }
}
