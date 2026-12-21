import { execSync } from 'node:child_process';
import { testWorkers, workerDatabaseUrl } from './test-database';

export default function setup() {
  if (process.env.SKIP_MIGRATE === '1') return;
  // One after another. `migrate deploy` creates a database that does not exist yet.
  for (let worker = 1; worker <= testWorkers; worker += 1) {
    execSync('pnpm exec prisma migrate deploy', {
      stdio: 'inherit',
      env: { ...process.env, DATABASE_URL: workerDatabaseUrl(worker) },
    });
  }
}
