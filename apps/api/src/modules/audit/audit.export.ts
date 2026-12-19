import type { Response } from 'express';
import type { ActivityLog, User } from '@prisma/client';
import {
  ACTIVITY_ACTIONS,
  AUDIT_EXPORT_MAX_ROWS,
  dayRangeInZone,
  type AuditExportQuery,
} from '@work/shared';
import { csvRow } from '../../lib/csv';
import { logger } from '../../lib/logger';
import { prisma } from '../../lib/prisma';
import type { OrgContext } from '../../middleware/organization';
import * as repo from './audit.repository';
import * as audit from './audit.service';

const BATCH_SIZE = 1000;

/** The cap, as a value a test can lower. Production never changes it. */
export const exportLimits = { maxRows: AUDIT_EXPORT_MAX_ROWS };
const BOM = '\uFEFF'; // so Excel reads the file as UTF-8 and keeps accents and non-Latin names

const HEADER = [
  'Time (UTC)',
  'Actor',
  'Actor ID',
  'Action',
  'What happened',
  'Resource type',
  'Resource ID',
  'Details',
];

type Row = ActivityLog & { actor: Pick<User, 'id' | 'name'> | null };

function toCells(row: Row): unknown[] {
  return [
    row.createdAt.toISOString(),
    row.actor?.name ?? '',
    row.actorId ?? '',
    row.action,
    (ACTIVITY_ACTIONS as Record<string, string>)[row.action] ?? '',
    row.resourceType,
    row.resourceId ?? '',
    row.metadata == null ? '' : JSON.stringify(row.metadata),
  ];
}

/**
 * Streams the filtered audit log as CSV, newest first, at most AUDIT_EXPORT_MAX_ROWS rows. Rows
 * are read and written in batches, so memory stays flat. Every cell goes through `csvCell`, which
 * defuses spreadsheet formulas. When more rows match than the cap, the response says so in the
 * `X-Export-Truncated` header and in a closing line of the file itself.
 *
 * The export is logged before it starts, and that entry is left out of the file by its id, so a
 * file never contains its own export record. (A time bound would also drop entries dated after
 * "now", such as imported or clock-skewed ones, so the id is the safer way to leave it out.)
 */
export async function streamCsv(ctx: OrgContext, query: AuditExportQuery, res: Response) {
  const { organization, user } = ctx;
  const { start, end } = dayRangeInZone(query, organization.timezone);
  const startedAt = new Date();
  const filter: repo.AuditFilter = {
    action: query.action,
    actorId: query.actorId,
    resourceType: query.resourceType,
    start,
    end,
  };

  const total = await repo.countActivity(organization.id, filter);
  const max = exportLimits.maxRows;
  const limit = Math.min(total, max);
  const truncated = total > max;

  const logged = await prisma.$transaction((tx) =>
    audit.record(tx, {
      organizationId: organization.id,
      actorId: user.id,
      action: 'audit.exported',
      resourceType: 'organization',
      resourceId: organization.id,
      metadata: {
        rows: limit,
        truncated,
        filters: {
          from: query.from ?? null,
          to: query.to ?? null,
          actorId: query.actorId ?? null,
          action: query.action ?? null,
          resourceType: query.resourceType ?? null,
        },
      },
    }),
  );

  const stamp = startedAt.toISOString().slice(0, 10);
  res.status(200).set({
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="audit-log-${organization.slug}-${stamp}.csv"`,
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

  try {
    await write(BOM + csvRow(HEADER));
    const where = repo.auditWhere(organization.id, { ...filter, excludeId: logged.id });
    let cursor: { createdAt: Date; id: string } | null = null;
    let sent = 0;
    while (sent < limit && !closed) {
      const batch = await repo.activityBatch(where, cursor, Math.min(BATCH_SIZE, limit - sent));
      if (batch.length === 0) break;
      await write(batch.map((row) => csvRow(toCells(row))).join(''));
      sent += batch.length;
      const last = batch[batch.length - 1]!;
      cursor = { createdAt: last.createdAt, id: last.id };
    }
    if (truncated && !closed) {
      await write(
        csvRow([
          `Export truncated: only the newest ${max} of ${total} entries are included. Narrow the dates or filters to export the rest.`,
        ]),
      );
    }
    res.end();
  } catch (err) {
    // Headers are out, so an error page is impossible. Cut the connection so the download fails
    // instead of looking like a complete file.
    logger.error({ err }, 'Audit export failed part-way');
    res.destroy();
  }
}
