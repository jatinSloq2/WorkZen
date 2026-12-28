import type { Prisma } from '@prisma/client';
import {
  dayRangeInZone,
  type ActivityAction,
  type ActivityDto,
  type ActivityListQuery,
  type AuditListQuery,
} from '@work/shared';
import { pageOf, skipTake } from '../../lib/pagination';
import { requestSource } from '../../lib/request-source';
import { captureSlack } from '../slack/slack.capture';
import { capture } from '../webhooks/webhooks.capture';
import * as repo from './audit.repository';

type Db = Prisma.TransactionClient;

export type ActivityInput = {
  organizationId: string;
  /** Null for system actions. */
  actorId: string | null;
  action: ActivityAction;
  resourceType:
    | 'organization'
    | 'member'
    | 'invitation'
    | 'department'
    | 'team'
    | 'profile'
    | 'capacity'
    | 'project'
    | 'milestone'
    | 'issue'
    | 'label'
    | 'custom_field'
    | 'comment'
    | 'attachment'
    | 'holiday_calendar'
    | 'holiday'
    | 'time_off'
    | 'work_log'
    | 'import_job'
    | 'issue_template'
    | 'project_template'
    | 'recurring_rule'
    | 'integration'
    | 'api_key'
    | 'webhook'
    | 'calendar_feed';
  resourceId?: string | null;
  metadata?: Record<string, unknown>;
};

/**
 * Call this with the same transaction client as the change it records,
 * so a change and its log entry either both happen or neither does.
 */
export async function record(db: Db, input: ActivityInput) {
  // Phase I1: entries made through the public API say so, with the key's prefix.
  const source = requestSource.getStore();
  const metadata = source ? { ...input.metadata, ...source } : input.metadata;
  const entry = await repo.createActivity(
    {
      organizationId: input.organizationId,
      actorId: input.actorId,
      action: input.action,
      resourceType: input.resourceType,
      resourceId: input.resourceId ?? null,
      metadata: (metadata ?? undefined) as Prisma.InputJsonValue | undefined,
    },
    db,
  );
  // Phase I2: queue webhooks in the same transaction as the change.
  await capture(db, input);
  await captureSlack(db, input);
  return entry;
}

type Row = Awaited<ReturnType<typeof repo.listActivity>>['rows'][number];

/** Some MariaDB setups hand JSON back as text, so accept both. */
function readMetadata(value: unknown): Record<string, unknown> | null {
  if (value == null) return null;
  if (typeof value === 'string') {
    try {
      return JSON.parse(value) as Record<string, unknown>;
    } catch {
      return null;
    }
  }
  return value as Record<string, unknown>;
}

export const toActivityDto = (row: Row): ActivityDto => ({
  id: row.id,
  action: row.action,
  resourceType: row.resourceType,
  resourceId: row.resourceId,
  actor: row.actor,
  metadata: readMetadata(row.metadata),
  createdAt: row.createdAt.toISOString(),
});

/** The older callers (overview) pass only paging and an action; the screen adds the rest. */
export type ActivityQuery = ActivityListQuery &
  Partial<Pick<AuditListQuery, 'from' | 'to' | 'actorId' | 'resourceType'>>;

export async function list(organizationId: string, query: ActivityQuery, timezone = 'UTC') {
  const { start, end } = dayRangeInZone(query, timezone);
  const { rows, total } = await repo.listActivity(
    organizationId,
    { action: query.action, actorId: query.actorId, resourceType: query.resourceType, start, end },
    skipTake(query.page, query.pageSize),
  );
  return pageOf(rows.map(toActivityDto), total, query.page, query.pageSize);
}
