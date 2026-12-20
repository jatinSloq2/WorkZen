import { prisma } from '../src/lib/prisma';
import { runStaffCommand } from '../src/modules/platform-admin/platform-staff.admin';

// Creates, lists, disables and re-enables platform staff. Run by a person with server access:
//   pnpm --filter @work/api platform-staff create someone@example.com --role operator --note "Support"
//   pnpm --filter @work/api platform-staff list
//   pnpm --filter @work/api platform-staff disable someone@example.com
//   pnpm --filter @work/api platform-staff enable someone@example.com
// There is no other way to create staff: no web page and no API.

async function main() {
  const code = await runStaffCommand(process.argv.slice(2), (line) => process.stdout.write(`${line}\n`));
  await prisma.$disconnect();
  process.exit(code);
}

main().catch(async (err) => {
  process.stderr.write(`Failed: ${err instanceof Error ? err.message : String(err)}\n`);
  await prisma.$disconnect();
  process.exit(1);
});
