import { IMPORT_RESULT_KEEP_DAYS } from '@work/shared';
import { logger } from '../../lib/logger';
import { getStorage } from '../../lib/storage';
import * as runRepo from './csv-import.run.repository';

const BATCH = 100;

/**
 * Phase 12B-2b. Seven days after an import ended, removes its stored upload and its failed-rows
 * report, clears the row details that may quote the file, and marks the job purged. Files go
 * FIRST: a job whose removal failed is found again next time, and removing a missing object is not
 * an error. Safe to run any number of times.
 */
export async function purgeImportResults(now = new Date()): Promise<{ purged: number }> {
  const before = new Date(now.getTime() - IMPORT_RESULT_KEEP_DAYS * 86_400_000);
  let purged = 0;
  for (;;) {
    const due = await runRepo.dueForResultPurge(before, BATCH);
    if (due.length === 0) break;
    let progressed = 0;
    for (const job of due) {
      try {
        if (job.reportStorageKey) await getStorage().remove(job.reportStorageKey);
        if (job.storageKey) await getStorage().remove(job.storageKey);
      } catch (err) {
        const code = (err as { code?: string }).code;
        if (code !== 'STORAGE_NOT_CONFIGURED') {
          logger.warn({ importJobId: job.id }, 'Could not remove the files of a finished import');
          continue;
        }
      }
      purged += await runRepo.markPurged(job.id, now);
      progressed += 1;
    }
    if (progressed === 0 || due.length < BATCH) break;
  }
  return { purged };
}
