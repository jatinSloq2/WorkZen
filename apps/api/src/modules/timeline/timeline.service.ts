import type { Prisma } from '@prisma/client';
import {
  TIMELINE_KINDS,
  issueKey,
  type TimelineChangeDto,
  type TimelineEntryDto,
  type TimelineKind,
  type TimelineQuery,
} from '@work/shared';
import { prisma } from '../../lib/prisma';
import { pageOf, skipTake } from '../../lib/pagination';
import type { OrgContext } from '../../middleware/organization';
import * as commentsRepo from '../comments/comments.repository';
import * as comments from '../comments/comments.service';
import type { IssueRow } from '../issues/issues.repository';
import * as issues from '../issues/issues.service';
import * as reactionsRepo from '../reactions/reactions.repository';

/**
 * The issue timeline is a merge of sources, each already sorted. A source returns its newest
 * `take` entries and how many it has in all, so the merged page is exact however the sources
 * interleave. Status changes come from `issue_status_history` (who, when, reason); the
 * `issue.transitioned` audit rows are left out here so a change is never listed twice.
 */
export type TimelineSource = {
  kinds: readonly TimelineKind[];
  fetch: (
    ctx: OrgContext,
    issue: IssueRow,
    q: { order: 'asc' | 'desc'; take: number; kinds: readonly TimelineKind[] },
  ) => Promise<{ entries: TimelineEntryDto[]; total: number }>;
};

const asObject = (value: unknown): Record<string, unknown> => {
  let v = value;
  if (typeof v === 'string') {
    try {
      v = JSON.parse(v);
    } catch {
      return {};
    }
  }
  return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
};
const str = (v: unknown) => (typeof v === 'string' ? v : null);
const named = (v: unknown) => str(asObject(v).name);

/**
 * What each audit action means on a timeline. Anything not listed is left off. `issue.transitioned`
 * is deliberately absent: status changes are read from `issue_status_history` (`historySource`).
 */
const ACTIONS: Record<string, { kind: Exclude<TimelineKind, 'comment'>; describe: (m: Record<string, unknown>) => { summary: string; changes: TimelineChangeDto[] } }> = {
  'issue.created': { kind: 'activity', describe: () => ({ summary: 'created this issue', changes: [] }) },
  'issue.updated': {
    kind: 'field',
    describe: (m) => {
      const fields = Array.isArray(m.fields) ? m.fields.filter((f): f is string => typeof f === 'string') : [];
      return {
        summary: fields.length > 0 ? `changed the ${fields.join(', ')}` : 'changed this issue',
        changes: fields.map((field) => ({ field, from: null, to: null })),
      };
    },
  },
  'issue.assigned': {
    kind: 'field',
    describe: (m) => {
      const from = named(m.from);
      const to = named(m.to);
      return {
        summary: to ? `assigned this to ${to}` : 'removed the assignee',
        changes: [{ field: 'Assignee', from, to }],
      };
    },
  },
  'issue.link_added': {
    kind: 'activity',
    describe: (m) => ({
      summary: `linked this to ${str(asObject(m.other).key) ?? 'another issue'}`,
      changes: [],
    }),
  },
  'issue.link_removed': {
    kind: 'activity',
    describe: (m) => ({
      summary: `removed the link to ${str(asObject(m.other).key) ?? 'another issue'}`,
      changes: [],
    }),
  },
  'attachment.added': {
    kind: 'activity',
    describe: (m) => ({ summary: `attached ${str(m.filename) ?? 'a file'}`, changes: [] }),
  },
  'attachment.deleted': {
    kind: 'activity',
    describe: (m) => ({ summary: `removed the attachment ${str(m.filename) ?? 'a file'}`, changes: [] }),
  },
  'issue.cloned': { kind: 'activity', describe: () => ({ summary: 'cloned this issue', changes: [] }) },
  'issue.moved': {
    kind: 'activity',
    describe: (m) => ({
      summary: str(m.project) ? `moved this issue to ${str(m.project)}` : 'moved this issue to another project',
      changes: [],
    }),
  },
  'issue.merged': {
    kind: 'activity',
    describe: (m) => ({
      summary: `merged this issue into ${str(asObject(m.into).key) ?? 'another issue'}`,
      changes: [],
    }),
  },
  'issue.restored': { kind: 'activity', describe: () => ({ summary: 'restored this issue from the trash', changes: [] }) },
};

const commentSource: TimelineSource = {
  kinds: ['comment'],
  async fetch(ctx, issue, { order, take, kinds }) {
    if (!kinds.includes('comment')) return { entries: [], total: 0 };
    const { rows, total } = await commentsRepo.listLive(ctx.organization.id, issue.id, order, take);
    const reactions = reactionsRepo.summarize(
      await reactionsRepo.forTargets(ctx.organization.id, rows.map((r) => r.id)),
      ctx.membership.id,
    );
    return {
      total,
      entries: rows.map((r) => ({
        id: `comment:${r.id}`,
        kind: 'comment' as const,
        at: r.createdAt.toISOString(),
        actor: r.author ? { id: r.author.id, name: r.author.user.name } : null,
        comment: comments.toDto(ctx, issue, r, [], reactions),
        summary: null,
        reason: null,
        changes: [],
      })),
    };
  },
};

/**
 * Status changes, from the history table that every transition writes in its own transaction.
 * A row with no "from" is where the issue began (create, clone, the Phase 7 backfill): the
 * `issue.created` and `issue.cloned` entries already say that, so it is not a change and is left out.
 */
const historySource: TimelineSource = {
  kinds: ['status'],
  async fetch(ctx, issue, { order, take, kinds }) {
    if (!kinds.includes('status')) return { entries: [], total: 0 };
    const where: Prisma.IssueStatusHistoryWhereInput = {
      organizationId: ctx.organization.id,
      issueId: issue.id,
      fromStatusId: { not: null },
    };
    const [rows, total] = await Promise.all([
      prisma.issueStatusHistory.findMany({
        where,
        include: {
          from: { select: { name: true } },
          to: { select: { name: true } },
          actor: { select: { id: true, name: true } },
        },
        orderBy: [{ createdAt: order }, { id: order }],
        take,
      }),
      prisma.issueStatusHistory.count({ where }),
    ]);
    return {
      total,
      entries: rows.map((r) => {
        const from = r.from?.name ?? null;
        return {
          id: `status:${r.id}`,
          kind: 'status' as const,
          at: r.createdAt.toISOString(),
          actor: r.actor ? { id: r.actor.id, name: r.actor.name } : null,
          comment: null,
          summary: `moved this from ${from ?? 'a previous status'} to ${r.to.name}`,
          reason: r.reason,
          changes: [{ field: 'Status', from, to: r.to.name }],
        };
      }),
    };
  },
};

const activitySource: TimelineSource = {
  kinds: ['field', 'activity'],
  async fetch(ctx, issue, { order, take, kinds }) {
    const actions = Object.entries(ACTIONS)
      .filter(([, a]) => kinds.includes(a.kind))
      .map(([action]) => action);
    if (actions.length === 0) return { entries: [], total: 0 };
    const key = issueKey(issue.project.key, issue.number);
    const where: Prisma.ActivityLogWhereInput = {
      organizationId: ctx.organization.id,
      resourceType: 'issue',
      action: { in: actions },
      OR: [
        { resourceId: issue.id },
        // A merge is logged on the issue that went away. The survivor shows it too.
        { action: 'issue.merged', metadata: { path: '$.into.key', equals: key } },
      ],
    };
    const [rows, total] = await Promise.all([
      prisma.activityLog.findMany({
        where,
        include: { actor: { select: { id: true, name: true } } },
        orderBy: [{ createdAt: order }, { id: order }],
        take,
      }),
      prisma.activityLog.count({ where }),
    ]);
    return {
      total,
      entries: rows.map((r) => {
        const meta = asObject(r.metadata);
        const spec = ACTIONS[r.action]!;
        const described = spec.describe(meta);
        const summary =
          r.action === 'issue.merged' && r.resourceId !== issue.id
            ? `merged ${str(meta.key) ?? 'another issue'} into this issue`
            : described.summary;
        return {
          id: `activity:${r.id}`,
          kind: spec.kind,
          at: r.createdAt.toISOString(),
          actor: r.actor ? { id: r.actor.id, name: r.actor.name } : null,
          comment: null,
          summary,
          reason: null,
          changes: described.changes,
        };
      }),
    };
  },
};

export const SOURCES: TimelineSource[] = [commentSource, historySource, activitySource];

export async function list(ctx: OrgContext, issueRef: string, query: TimelineQuery) {
  const issue = await issues.loadVisible(ctx, issueRef);
  const kinds = query.kinds && query.kinds.length > 0 ? query.kinds : TIMELINE_KINDS;
  const { skip, take } = skipTake(query.page, query.pageSize);
  const results = await Promise.all(
    SOURCES.map((s) => s.fetch(ctx, issue, { order: query.order, take: skip + take, kinds })),
  );
  const dir = query.order === 'asc' ? 1 : -1;
  const merged = results
    .flatMap((r) => r.entries)
    .sort((a, b) => (a.at < b.at ? -dir : a.at > b.at ? dir : a.id < b.id ? -dir : dir));
  const total = results.reduce((n, r) => n + r.total, 0);
  return pageOf(merged.slice(skip, skip + take), total, query.page, query.pageSize);
}
