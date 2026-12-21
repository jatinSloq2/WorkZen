import { availableParallelism } from 'node:os';

/**
 * Test files run side by side. Each worker has a database of its own, because every test empties
 * the database it uses: work_platform_test_w1, work_platform_test_w2, and so on.
 * Set TEST_WORKERS to choose how many (1 runs the files one after another).
 */
const baseUrl = process.env.TEST_DATABASE_URL ?? 'mysql://work:work@localhost:3307/work_platform_test';

export const testWorkers =
  Number(process.env.TEST_WORKERS) || Math.max(1, Math.min(6, availableParallelism() - 2));

export function workerDatabaseUrl(worker: number | string): string {
  const url = new URL(baseUrl);
  url.pathname = `${url.pathname}_w${worker}`;
  return url.toString();
}
