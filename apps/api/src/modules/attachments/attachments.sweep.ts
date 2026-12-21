import { env } from '../../config/env';
import { logger } from '../../lib/logger';
import { prisma } from '../../lib/prisma';
import { getStorage, type ObjectStorage } from '../../lib/storage';
import { listObjects, type ObjectLister } from '../../lib/storage-list';

/**
 * The storage sweep (Phase 12C). Attachment files are never deleted when an attachment is removed:
 * the row is soft deleted, and a merge makes copies of rows that share one stored file. So files
 * pile up. This frees them, and only when that is certainly safe.
 *
 * What it will delete, and nothing else:
 * - Only keys shaped exactly like an attachment's key, `orgs/<org>/issues/<issue>/<id>`. Anything
 *   else in the bucket is left alone, in particular workspace export files (`.../exports/...`) and
 *   CSV import files (`.../imports/...`), which have their own purge jobs.
 * - Pass 1: a key whose rows are ALL removed (no live attachment in ANY organization uses it) and
 *   whose newest removal is older than the grace period. After the file is deleted, those rows get
 *   a `swept:` key, so a later run does not look at them again and nothing points at a missing file.
 * - Pass 2, only when STORAGE_SWEEP_UNREFERENCED is on: a file with no row at all, in any state, in
 *   any organization, last written before the grace period (for example the file of an issue that
 *   was purged from the trash).
 *
 * Idempotent (a second run finds nothing), batched (never more than one batch in memory), and it
 * reports counts only. A failure on one file never stops the rest, and the file is tried again next run.
 */

/** `orgs/<uuid>/issues/<uuid>/<uuid>`: what attachments.service writes. */
export const ATTACHMENT_KEY =
  /^orgs\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/issues\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const ATTACHMENT_LIST_PREFIX = 'orgs/';
/** Put in front of the key of a row whose file was deleted. It can never match ATTACHMENT_KEY. */
export const SWEPT_PREFIX = 'swept:';

const DAY_MS = 86_400_000;

export type SweepOptions = {
  now?: Date;
  graceDays?: number;
  /** Rows (pass 1) or listed objects per round. */
  batchSize?: number;
  storage?: ObjectStorage;
  includeUnreferenced?: boolean;
  lister?: ObjectLister;
  /** A ceiling on pages listed in pass 2 per run, so one run is always bounded. */
  maxListPages?: number;
};

export type SweepResult = {
  /** Distinct keys looked at in pass 1. */
  checked: number;
  deleted: number;
  /** Pass 1 keys left alone: a live row uses them, or the newest removal is inside the grace period. */
  kept: number;
  failed: number;
  /** Pass 2. */
  unreferencedDeleted: number;
  unreferencedFailed: number;
};

async function removeFile(storage: ObjectStorage, key: string): Promise<boolean> {
  try {
    await storage.remove(key);
    return true;
  } catch {
    return false;
  }
}

async function sweepRemovedAttachments(
  storage: ObjectStorage,
  cutoff: Date,
  batchSize: number,
  result: SweepResult,
) {
  let cursor: string | undefined;
  for (;;) {
    const rows = await prisma.attachment.findMany({
      // Only rows removed before the cutoff can start a deletion. Whether the newest row of the key is
      // old enough is checked below, over all of the key's rows.
      where: {
        deletedAt: { not: null, lt: cutoff },
        storageKey: { startsWith: ATTACHMENT_LIST_PREFIX },
        // Rows already handled in this run are behind the cursor, even though their keys changed.
        ...(cursor ? { id: { gt: cursor } } : {}),
      },
      select: { id: true, storageKey: true },
      orderBy: { id: 'asc' },
      take: batchSize,
    });
    if (rows.length === 0) return;
    cursor = rows[rows.length - 1]!.id;

    const keys = [...new Set(rows.map((r) => r.storageKey).filter((k) => ATTACHMENT_KEY.test(k)))];
    if (keys.length === 0) continue;
    result.checked += keys.length;

    // Two queries for the whole batch, over every organization: which keys a live row still uses, and
    // when each key's newest row was removed.
    const [live, newest] = await Promise.all([
      prisma.attachment.findMany({
        where: { storageKey: { in: keys }, deletedAt: null },
        select: { storageKey: true },
        distinct: ['storageKey'],
      }),
      prisma.attachment.groupBy({
        by: ['storageKey'],
        where: { storageKey: { in: keys } },
        _max: { deletedAt: true },
      }),
    ]);
    const inUse = new Set(live.map((r) => r.storageKey));
    const removedAt = new Map(newest.map((r) => [r.storageKey, r._max.deletedAt]));

    for (const key of keys) {
      const last = removedAt.get(key);
      if (inUse.has(key) || !last || last >= cutoff) {
        result.kept += 1;
        continue;
      }
      if (!(await removeFile(storage, key))) {
        result.failed += 1;
        continue;
      }
      // Only removed rows can have this key (no live row uses it), and they stop being candidates.
      await prisma.attachment.updateMany({
        where: { storageKey: key, deletedAt: { not: null } },
        data: { storageKey: `${SWEPT_PREFIX}${key}` },
      });
      result.deleted += 1;
    }
  }
}

async function sweepUnreferencedFiles(
  storage: ObjectStorage,
  lister: ObjectLister,
  cutoff: Date,
  maxPages: number,
  result: SweepResult,
) {
  let token: string | undefined;
  let pages = 0;
  do {
    const page = await lister(ATTACHMENT_LIST_PREFIX, token);
    token = page.next;
    pages += 1;
    const old = page.objects.filter((o) => ATTACHMENT_KEY.test(o.key) && o.lastModified < cutoff);
    if (old.length > 0) {
      // A row in ANY state, in any organization, means the file is not unreferenced.
      const known = await prisma.attachment.findMany({
        where: { storageKey: { in: old.map((o) => o.key) } },
        select: { storageKey: true },
        distinct: ['storageKey'],
      });
      const used = new Set(known.map((r) => r.storageKey));
      for (const o of old) {
        if (used.has(o.key)) continue;
        if (await removeFile(storage, o.key)) result.unreferencedDeleted += 1;
        else result.unreferencedFailed += 1;
      }
    }
  } while (token && pages < maxPages);
}

export async function sweepAttachmentObjects(options: SweepOptions = {}): Promise<SweepResult> {
  const now = options.now ?? new Date();
  const graceDays = options.graceDays ?? env.STORAGE_SWEEP_GRACE_DAYS;
  const cutoff = new Date(now.getTime() - graceDays * DAY_MS);
  const batchSize = options.batchSize ?? 200;
  const storage = options.storage ?? getStorage();
  const result: SweepResult = { checked: 0, deleted: 0, kept: 0, failed: 0, unreferencedDeleted: 0, unreferencedFailed: 0 };

  await sweepRemovedAttachments(storage, cutoff, batchSize, result);
  if (options.includeUnreferenced ?? env.STORAGE_SWEEP_UNREFERENCED) {
    await sweepUnreferencedFiles(storage, options.lister ?? listObjects, cutoff, options.maxListPages ?? 200, result);
  }
  if (result.failed > 0 || result.unreferencedFailed > 0) {
    logger.warn({ failed: result.failed, unreferencedFailed: result.unreferencedFailed }, 'Some stored files could not be deleted; they are tried again next run');
  }
  return result;
}
