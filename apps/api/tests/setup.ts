import { vi } from 'vitest';

// Replace the BullMQ-backed queue with an in-memory mailbox.
vi.mock('../src/jobs/queues', () => import('./fake-queues'));
