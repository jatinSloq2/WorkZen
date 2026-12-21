import { vi } from 'vitest';
import { workerDatabaseUrl } from './test-database';

// Runs before the test file is imported, so the app connects to this worker's database.
process.env.DATABASE_URL = workerDatabaseUrl(process.env.VITEST_POOL_ID ?? 1);

// Replace the BullMQ-backed queue with an in-memory mailbox.
vi.mock('../src/jobs/queues', () => import('./fake-queues'));
// Replace S3 with an in-memory store, so tests need no bucket.
vi.mock('../src/lib/storage', () => import('./fake-storage'));
