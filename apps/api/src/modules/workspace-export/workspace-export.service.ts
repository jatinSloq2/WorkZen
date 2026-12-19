import {
  DATA_EXPORT_LIST_LIMIT,
  DATA_EXPORT_MAX_PER_DAY,
  dataExportFilename,
  linkLifetimeSeconds,
  nextExportAllowedAt,
  type DataExportDownloadDto,
  type DataExportDto,
  type DataExportListDto,
} from '@work/shared';
import { enqueueDataExport } from '../../jobs/queues';
import { AppError, isUniqueViolation } from '../../lib/errors';
import { logger } from '../../lib/logger';
import { prisma } from '../../lib/prisma';
import { getStorage } from '../../lib/storage';
import type { OrgContext } from '../../middleware/organization';
import * as audit from '../audit/audit.service';
import * as repo from './workspace-export.repository';

/**
 * Phase 12B-3: the owner's data export. Owner only (`data.export`); the routes check the permission
 * and every query here is scoped by the workspace in the URL, so another workspace's export is a 404.
 *
 * Asking for one only writes a row (status queued) and tells the worker; the ZIP is built in the
 * background (jobs/data-exports.ts). Two rules, both enforced in the database as well as here:
 *  - one export at a time: `active_organization_id` is unique and set while queued or running;
 *  - two requests in any rolling 24 hours (failed ones count).
 * The row lock on the workspace makes two simultaneous requests wait for each other, so the second
 * gets a clear answer instead of a database error.
 */

const notFound = () => new AppError(404, 'EXPORT_NOT_FOUND', 'Export not found');
const inProgress = () =>
  new AppError(
    409,
    'EXPORT_IN_PROGRESS',
    'An export is already being prepared. Wait for it to finish, then ask again if you need another',
  );

const canDownload = (row: repo.ExportRow, now: Date) =>
  row.status === 'done' && !!row.storageKey && !!row.expiresAt && row.expiresAt > now;

export function toDto(row: repo.ExportRow, now = new Date()): DataExportDto {
  return {
    id: row.id,
    status: row.status,
    requestedBy: row.requestedBy
      ? { id: row.requestedBy.id, name: row.requestedBy.user.name }
      : null,
    createdAt: row.createdAt.toISOString(),
    startedAt: row.startedAt?.toISOString() ?? null,
    finishedAt: row.finishedAt?.toISOString() ?? null,
    expiresAt: row.expiresAt?.toISOString() ?? null,
    sizeBytes: row.sizeBytes === null ? null : Number(row.sizeBytes),
    error: row.status === 'failed' ? row.error : null,
    canDownload: canDownload(row, now),
  };
}

export async function list(ctx: OrgContext, now = new Date()): Promise<DataExportListDto> {
  const organizationId = ctx.organization.id;
  const since = new Date(now.getTime() - 24 * 60 * 60_000);
  const [rows, active, recent] = await Promise.all([
    repo.listRecent(organizationId, DATA_EXPORT_LIST_LIMIT),
    repo.findActive(organizationId),
    repo.requestTimesSince(organizationId, since),
  ]);
  const nextAt = nextExportAllowedAt(recent, now);
  const blockedReason = active ? 'in_progress' : nextAt ? 'daily_limit' : null;
  return {
    exports: rows.map((r) => toDto(r, now)),
    canRequest: blockedReason === null,
    blockedReason,
    nextRequestAt: nextAt?.toISOString() ?? null,
  };
}

export async function get(ctx: OrgContext, id: string): Promise<DataExportDto> {
  const row = await repo.findById(ctx.organization.id, id);
  if (!row) throw notFound();
  return toDto(row);
}

export async function request(ctx: OrgContext, now = new Date()): Promise<DataExportDto> {
  const organizationId = ctx.organization.id;
  let row: repo.ExportRow;
  try {
    row = await prisma.$transaction(async (tx) => {
      await repo.lockOrganization(organizationId, tx);
      if (await repo.findActive(organizationId, tx)) throw inProgress();

      const since = new Date(now.getTime() - 24 * 60 * 60_000);
      const recent = await repo.requestTimesSince(organizationId, since, tx);
      const nextAt = nextExportAllowedAt(recent, now);
      if (nextAt) {
        throw new AppError(
          429,
          'DATA_EXPORT_LIMIT',
          `You can ask for ${DATA_EXPORT_MAX_PER_DAY} exports in 24 hours. You can ask again after ${nextAt.toISOString()}`,
        );
      }

      const created = await repo.create(organizationId, ctx.membership.id, tx);
      await audit.record(tx, {
        organizationId,
        actorId: ctx.user.id,
        action: 'data_export.requested',
        resourceType: 'organization',
        resourceId: organizationId,
        metadata: {
          exportId: created.id,
          // The owner sees every project, so private ones are in the file. Said here on purpose.
          includesPrivateProjects: true,
          privateProjects: await repo.countPrivateProjects(organizationId, tx),
          includesAttachments: false,
        },
      });
      return created;
    });
  } catch (err) {
    // Another request slipped in between the check and the insert: the unique key said no.
    if (isUniqueViolation(err)) throw inProgress();
    throw err;
  }

  // After the commit. If Redis is down the row stays queued and the purge job queues it again.
  await enqueueDataExport(row.id).catch((err) =>
    logger.warn({ err, exportId: row.id }, 'Could not queue the data export; it will be retried'),
  );
  return toDto(row, now);
}

/**
 * A link to the ZIP, valid for 24 hours (or until the file expires, if that is sooner). Made on
 * request, after the permission check, and written to the audit log with who asked for it.
 */
export async function downloadLink(
  ctx: OrgContext,
  id: string,
  now = new Date(),
): Promise<DataExportDownloadDto> {
  const row = await repo.findById(ctx.organization.id, id);
  if (!row) throw notFound();
  if (row.status === 'expired' || (row.status === 'done' && row.expiresAt && row.expiresAt <= now)) {
    throw new AppError(410, 'EXPORT_EXPIRED', 'This export has expired. Ask for a new one');
  }
  if (row.status !== 'done' || !row.storageKey || !row.expiresAt) {
    throw new AppError(409, 'EXPORT_NOT_READY', 'This export is not ready to download');
  }
  const filename = dataExportFilename(ctx.organization.slug, row.finishedAt ?? row.createdAt);
  const link = await getStorage().signedGetUrl(row.storageKey, {
    filename,
    contentType: 'application/zip',
    inline: false,
    expiresInSeconds: linkLifetimeSeconds(now, row.expiresAt),
  });
  await prisma.$transaction((tx) =>
    audit.record(tx, {
      organizationId: ctx.organization.id,
      actorId: ctx.user.id,
      action: 'data_export.downloaded',
      resourceType: 'organization',
      resourceId: ctx.organization.id,
      metadata: { exportId: row.id, linkExpiresAt: link.expiresAt.toISOString() },
    }),
  );
  return { url: link.url, expiresAt: link.expiresAt.toISOString(), filename };
}
