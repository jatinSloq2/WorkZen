import { logger } from '../../lib/logger';
import { getStorage } from '../../lib/storage';
import * as repo from './csv-import.repository';

const BATCH = 100;
/** Expired rows (no file, no content) are kept this long, then deleted. */
const KEEP_EXPIRED_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Phase 12B-2a. Expires drafts that were not confirmed within 24 hours: removes the stored file,
 * then marks the row expired and drops the content kept on it. Safe to run any number of times,
 * and safe if it stops half way: the file is removed BEFORE the row changes, so a draft whose
 * removal failed is simply found again next time, and removing a missing object is not an error.
 */
export async function purgeExpiredImports(now = new Date()): Promise<{ expired: number }> {
  let expired = 0;
  for (;;) {
    const due = await repo.dueForExpiry(now, BATCH);
    if (due.length === 0) break;
    let progressed = 0;
    for (const job of due) {
      if (job.storageKey) {
        try {
          await getStorage().remove(job.storageKey);
        } catch (err) {
          // No bucket configured, or storage is down. Leave the row for the next run, unless
          // storage is simply not set up (then there is no object to keep).
          const code = (err as { code?: string }).code;
          if (code !== 'STORAGE_NOT_CONFIGURED') {
            logger.warn({ jobId: job.id }, 'Could not remove an expired import file');
            continue;
          }
        }
      }
      expired += await repo.markExpired(job.id, now);
      progressed += 1;
    }
    if (progressed === 0 || due.length < BATCH) break;
  }
  await repo.deleteOldExpired(new Date(now.getTime() - KEEP_EXPIRED_MS));
  return { expired };
}
