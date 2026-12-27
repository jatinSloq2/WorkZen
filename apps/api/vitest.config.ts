import { defineConfig } from 'vitest/config';
import { testWorkers, workerDatabaseUrl } from './tests/test-database';

export default defineConfig({
  test: {
    environment: 'node',
    globalSetup: ['tests/global-setup.ts'],
    setupFiles: ['tests/setup.ts'],
    // Files run side by side, one database per worker (see tests/test-database.ts).
    pool: 'forks',
    poolOptions: { forks: { minForks: 1, maxForks: testWorkers } },
    // Longer than for a single worker: the workers share the database server and the processor.
    testTimeout: 60_000,
    hookTimeout: 60_000,
    env: {
      NODE_ENV: 'test',
      // Phase 13A: a fixed key so stored test secrets stay readable. Never used outside tests.
      TWO_FACTOR_ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
      // Phase I0: test-only key for integration secrets.
      INTEGRATION_ENCRYPTION_KEY: 'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210',
      // Phase I4: test-only GitHub App values. No test calls GitHub.
      GITHUB_APP_ID: '1',
      GITHUB_APP_SLUG: 'workhuddle-test',
      GITHUB_APP_CLIENT_ID: 'test-client',
      GITHUB_APP_CLIENT_SECRET: 'test-client-secret',
      GITHUB_APP_PRIVATE_KEY: 'BEGIN test',
      GITHUB_WEBHOOK_SECRET: 'test-webhook-secret',
      DATABASE_URL: workerDatabaseUrl(1), // tests/setup.ts gives each worker its own
      WEB_ORIGIN: 'http://localhost:3000',
      LOG_LEVEL: 'silent',
    },
  },
});
