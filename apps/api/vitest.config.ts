import { defineConfig } from 'vitest/config';

const testDatabaseUrl =
  process.env.TEST_DATABASE_URL ?? 'mysql://work:work@localhost:3307/work_platform_test';

export default defineConfig({
  test: {
    environment: 'node',
    globalSetup: ['tests/global-setup.ts'],
    setupFiles: ['tests/setup.ts'],
    fileParallelism: false, // test files share one database
    testTimeout: 20_000,
    env: {
      NODE_ENV: 'test',
      DATABASE_URL: testDatabaseUrl,
      WEB_ORIGIN: 'http://localhost:3000',
      LOG_LEVEL: 'silent',
    },
  },
});
