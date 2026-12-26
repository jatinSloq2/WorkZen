import { randomBytes } from 'node:crypto';
import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';

const pairs = [
  ['.env.example', '.env'],
  ['apps/web/.env.example', 'apps/web/.env.local'],
];
for (const [from, to] of pairs) {
  if (!existsSync(to)) {
    copyFileSync(from, to);
    console.log(`Created ${to} from ${from}`);
    // Phase 13A: a fresh .env gets its own two-factor encryption key.
    if (to === '.env') {
      const text = readFileSync(to, 'utf8').replace(
        /^TWO_FACTOR_ENCRYPTION_KEY=\s*$/m,
        `TWO_FACTOR_ENCRYPTION_KEY=${randomBytes(32).toString('base64')}`,
      );
      // Phase I0: and its own key for integration secrets.
      writeFileSync(
        to,
        text.replace(
          /^INTEGRATION_ENCRYPTION_KEY=\s*$/m,
          `INTEGRATION_ENCRYPTION_KEY=${randomBytes(32).toString('base64')}`,
        ),
      );
    }
  }
}
