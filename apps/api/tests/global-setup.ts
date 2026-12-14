import { execSync } from 'node:child_process';

const url = process.env.TEST_DATABASE_URL ?? 'mysql://work:work@localhost:3306/work_platform_test';

export default function setup() {
  if (process.env.SKIP_MIGRATE === '1') return;
  execSync('pnpm exec prisma migrate deploy', {
    stdio: 'inherit',
    env: { ...process.env, DATABASE_URL: url },
  });
}
