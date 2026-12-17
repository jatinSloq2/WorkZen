import { vi } from 'vitest';

// Replace the BullMQ-backed queue with an in-memory mailbox.
vi.mock('../src/jobs/queues', () => import('./fake-queues'));
// Replace S3 with an in-memory store, so tests need no bucket.
vi.mock('../src/lib/storage', () => import('./fake-storage'));
