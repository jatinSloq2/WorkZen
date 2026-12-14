import { copyFileSync, existsSync } from 'node:fs';

const pairs = [
  ['.env.example', '.env'],
  ['apps/web/.env.example', 'apps/web/.env.local'],
];
for (const [from, to] of pairs) {
  if (!existsSync(to)) {
    copyFileSync(from, to);
    console.log(`Created ${to} from ${from}`);
  }
}
