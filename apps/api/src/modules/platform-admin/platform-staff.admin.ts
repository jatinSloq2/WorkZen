import { PLATFORM_ROLES, type PlatformRole } from '@work/shared';
import { prisma } from '../../lib/prisma';

/**
 * The only way to create platform staff: a command run by a person with server access
 * (apps/api/scripts/platform-staff.ts). There is no web or API path for it. Kept here, away from
 * the script file, so a test can run the same code.
 *
 *   create <email> [--role viewer|operator] [--note "text"]
 *   list
 *   disable <email>
 *   enable <email>
 *
 * A person can only become staff, or become staff again, while they have two-factor on.
 */

const USAGE = [
  'Usage:',
  '  platform-staff create <email> [--role viewer|operator] [--note "text"]',
  '  platform-staff list',
  '  platform-staff disable <email>',
  '  platform-staff enable <email>',
].join('\n');

type Print = (line: string) => void;

function flag(args: string[], name: string): string | undefined {
  const i = args.indexOf(name);
  return i === -1 ? undefined : args[i + 1];
}

const hasTwoFactor = async (userId: string) =>
  Boolean((await prisma.twoFactorSecret.findUnique({ where: { userId }, select: { confirmedAt: true } }))?.confirmedAt);

async function audit(userId: string, email: string, action: string, role: PlatformRole | null) {
  await prisma.platformAuditLog.create({
    data: { staffUserId: userId, staffEmail: email, action, metadata: { via: 'script', ...(role ? { role } : {}) } },
  });
}

/** Returns the exit code: 0 when it did what was asked, 1 when it refused or the input was wrong. */
export async function runStaffCommand(argv: string[], print: Print): Promise<number> {
  const [command, rawEmail, ...rest] = argv;
  const email = rawEmail?.trim().toLowerCase();

  if (command === 'list') {
    const rows = await prisma.platformStaff.findMany({
      orderBy: { createdAt: 'asc' },
      include: { user: { select: { email: true, name: true } } },
    });
    if (rows.length === 0) print('No platform staff.');
    for (const r of rows) {
      print(
        `${r.user.email}  ${r.role}  ${r.disabledAt ? `disabled ${r.disabledAt.toISOString()}` : 'active'}  created ${r.createdAt.toISOString()}${r.note ? `  note: ${r.note}` : ''}`,
      );
    }
    return 0;
  }

  if (!['create', 'disable', 'enable'].includes(command ?? '') || !email) {
    print(USAGE);
    return 1;
  }

  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) {
    print(`Refused: no account with the address ${email}. They must register first.`);
    return 1;
  }
  const existing = await prisma.platformStaff.findUnique({ where: { userId: user.id } });

  if (command === 'create') {
    const role = flag(rest, '--role') ?? 'viewer';
    if (!(PLATFORM_ROLES as readonly string[]).includes(role)) {
      print(`Refused: the role must be one of ${PLATFORM_ROLES.join(', ')}.`);
      return 1;
    }
    const note = flag(rest, '--note')?.slice(0, 255);
    if (!(await hasTwoFactor(user.id))) {
      print(`Refused: ${email} has not turned on two-factor sign-in. Staff must have it.`);
      return 1;
    }
    if (existing) {
      print(
        existing.disabledAt
          ? `Refused: ${email} is already staff but disabled. Use: enable ${email}`
          : `Refused: ${email} is already staff (${existing.role}).`,
      );
      return 1;
    }
    await prisma.platformStaff.create({ data: { userId: user.id, role: role as PlatformRole, note: note ?? null } });
    await audit(user.id, email, 'staff.created', role as PlatformRole);
    print(`Created platform staff ${email} as ${role}.`);
    return 0;
  }

  if (!existing) {
    print(`Refused: ${email} is not platform staff.`);
    return 1;
  }

  if (command === 'disable') {
    if (existing.disabledAt) {
      print(`${email} is already disabled. Nothing changed.`);
      return 0;
    }
    await prisma.platformStaff.update({ where: { id: existing.id }, data: { disabledAt: new Date() } });
    await audit(user.id, email, 'staff.disabled', null);
    print(`Disabled ${email}. They can no longer reach the platform area.`);
    return 0;
  }

  // enable
  if (!existing.disabledAt) {
    print(`${email} is already active. Nothing changed.`);
    return 0;
  }
  if (!(await hasTwoFactor(user.id))) {
    print(`Refused: ${email} no longer has two-factor sign-in turned on, so they cannot be re-enabled.`);
    return 1;
  }
  await prisma.platformStaff.update({ where: { id: existing.id }, data: { disabledAt: null } });
  await audit(user.id, email, 'staff.enabled', null);
  print(`Re-enabled ${email} as ${existing.role}.`);
  return 0;
}
