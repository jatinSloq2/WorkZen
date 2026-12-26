import type { Prisma } from '@prisma/client';
import { issueKey, type IssueListQuery } from '@work/shared';
import { AppError, fieldError } from '../../lib/errors';
import { prisma } from '../../lib/prisma';
import * as issues from '../issues/issues.service';
import { visibleProjects } from '../projects/projects.repository';
import type { ApiCaller } from './public-api.auth';

export const MAX_LIMIT = 100;
const DEFAULT_LIMIT = 50;

export function pageLimit(value: unknown): number {
  if (value === undefined) return DEFAULT_LIMIT;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > MAX_LIMIT) {
    throw fieldError(422, 'VALIDATION_FAILED', 'limit', `Choose a number from 1 to ${MAX_LIMIT}`);
  }
  return n;
}

const badCursor = () => fieldError(422, 'VALIDATION_FAILED', 'cursor', 'That cursor is not valid');
const encode = (parts: string[]) => Buffer.from(JSON.stringify(parts)).toString('base64url');
function decode(value: unknown, length: number): string[] | null {
  if (value === undefined) return null;
  try {
    const parts = JSON.parse(Buffer.from(String(value), 'base64url').toString('utf8')) as unknown;
    if (Array.isArray(parts) && parts.length === length && parts.every((p) => typeof p === 'string')) return parts;
  } catch {
    // falls through to the same answer
  }
  throw badCursor();
}

/** Rows were read with one extra, which tells whether there is a next page. */
function page<T, D>(rows: T[], limit: number, map: (row: T) => D, cursorOf: (row: T) => string[]) {
  const items = rows.slice(0, limit);
  return {
    items: items.map(map),
    nextCursor: rows.length > limit ? encode(cursorOf(items[items.length - 1]!)) : null,
  };
}

// ---------- Issues ----------

const person = { select: { id: true, user: { select: { name: true } } } } as const;
const issueSelect = {
  id: true,
  number: true,
  title: true,
  description: true,
  priority: true,
  startDate: true,
  dueDate: true,
  estimateHours: true,
  parentId: true,
  createdAt: true,
  updatedAt: true,
  project: { select: { id: true, key: true } },
  type: { select: { id: true, name: true } },
  status: { select: { id: true, name: true, category: true } },
  assignee: person,
  reporter: person,
  labels: { select: { label: { select: { id: true, name: true } } } },
} satisfies Prisma.IssueSelect;

type IssueRow = Prisma.IssueGetPayload<{ select: typeof issueSelect }>;

const named = (p: { id: string; user: { name: string } } | null) => (p ? { id: p.id, name: p.user.name } : null);
const date = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

/** A deliberately small shape: no links or references that could point into another project. */
const toIssue = (row: IssueRow) => ({
  id: row.id,
  key: issueKey(row.project.key, row.number),
  projectId: row.project.id,
  title: row.title,
  description: row.description,
  type: row.type,
  status: row.status,
  priority: row.priority,
  assignee: named(row.assignee),
  reporter: named(row.reporter),
  labels: row.labels.map((l) => l.label),
  parentId: row.parentId,
  startDate: date(row.startDate),
  dueDate: date(row.dueDate),
  estimateHours: row.estimateHours === null ? null : row.estimateHours.toNumber(),
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
});

/** 404, like any issue the person cannot see, when the key is limited to another project. */
export async function loadIssue(who: ApiCaller, ref: string) {
  const row = await issues.loadVisible(who.ctx, ref);
  if (who.projectId && row.project.id !== who.projectId) throw issues.notFound();
  return row;
}

export async function getIssue(who: ApiCaller, ref: string) {
  const { id } = await loadIssue(who, ref);
  return toIssue(
    await prisma.issue.findFirstOrThrow({
      where: { id, organizationId: who.ctx.organization.id },
      select: issueSelect,
    }),
  );
}

/** Oldest first, by (createdAt, id), so new issues never shift a page already read. */
export async function listIssues(who: ApiCaller, query: IssueListQuery, limit: number, cursor: unknown) {
  if (who.projectId && query.projectId && query.projectId !== who.projectId) {
    throw new AppError(404, 'PROJECT_NOT_FOUND', 'Project not found');
  }
  const where = await issues.listWhere(who.ctx, { ...query, projectId: who.projectId ?? query.projectId });
  const after = decode(cursor, 2);
  const createdAt = after ? new Date(after[0]!) : null;
  if (createdAt && Number.isNaN(createdAt.getTime())) throw badCursor();
  const rows = await prisma.issue.findMany({
    where: createdAt
      ? { AND: [where, { OR: [{ createdAt: { gt: createdAt } }, { createdAt, id: { gt: after![1]! } }] }] }
      : where,
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    take: limit + 1,
    select: issueSelect,
  });
  return page(rows, limit, toIssue, (r) => [r.createdAt.toISOString(), r.id]);
}

// ---------- Projects ----------

const projectSelect = {
  id: true,
  key: true,
  name: true,
  description: true,
  status: true,
  priority: true,
  visibility: true,
  startDate: true,
  targetDate: true,
} satisfies Prisma.ProjectSelect;

const toProject = (p: Prisma.ProjectGetPayload<{ select: typeof projectSelect }>) => ({
  ...p,
  startDate: date(p.startDate),
  targetDate: date(p.targetDate),
});

const projectScope = (who: ApiCaller): Prisma.ProjectWhereInput => ({
  AND: [
    { organizationId: who.ctx.organization.id, archivedAt: null },
    visibleProjects(who.ctx.membership.role, who.ctx.membership.id),
    ...(who.projectId ? [{ id: who.projectId }] : []),
  ],
});

export async function listProjects(who: ApiCaller, limit: number, cursor: unknown) {
  const after = decode(cursor, 1);
  const rows = await prisma.project.findMany({
    where: { AND: [projectScope(who), ...(after ? [{ key: { gt: after[0]! } }] : [])] },
    orderBy: { key: 'asc' },
    take: limit + 1,
    select: projectSelect,
  });
  return page(rows, limit, toProject, (r) => [r.key]);
}

export async function getProject(who: ApiCaller, id: string) {
  const row = await prisma.project.findFirst({
    where: { AND: [projectScope(who), { id }] },
    select: projectSelect,
  });
  if (!row) throw new AppError(404, 'PROJECT_NOT_FOUND', 'Project not found');
  return toProject(row);
}

// ---------- Members ----------

/** Names and roles only. Never email addresses, whatever the creator's role. */
export async function listMembers(who: ApiCaller, limit: number, cursor: unknown) {
  const after = decode(cursor, 1);
  const rows = await prisma.organizationMember.findMany({
    where: { organizationId: who.ctx.organization.id, ...(after ? { id: { gt: after[0]! } } : {}) },
    orderBy: { id: 'asc' },
    take: limit + 1,
    select: { id: true, role: true, user: { select: { name: true } } },
  });
  return page(rows, limit, (r) => ({ id: r.id, name: r.user.name, role: r.role }), (r) => [r.id]);
}
