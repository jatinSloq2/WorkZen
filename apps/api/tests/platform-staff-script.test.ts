import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { runStaffCommand } from '../src/modules/platform-admin/platform-staff.admin';
import { resetDatabase, resetKeepingUsers, signedInClient } from './helpers';
import { twoFactorUser } from './security-helpers';

/** The staff command line (apps/api/scripts/platform-staff.ts runs the same function). */

async function run(...argv: string[]) {
  const lines: string[] = [];
  const code = await runStaffCommand(argv, (line) => lines.push(line));
  return { code, text: lines.join('\n') };
}

const staffRows = () => prisma.platformStaff.findMany({ include: { user: { select: { email: true } } } });
const staffActions = async () =>
  (await prisma.platformAuditLog.findMany({ orderBy: { createdAt: 'asc' } })).map((r) => r.action);

beforeAll(async () => {
  await resetDatabase();
  await twoFactorUser('with2fa@example.com', 'Wanda Two');
  await signedInClient('plain@example.com', 'Paul Plain');
});
beforeEach(async () => {
  await resetKeepingUsers();
  await prisma.platformStaff.deleteMany();
  await prisma.platformAuditLog.deleteMany();
});

describe('platform-staff script', () => {
  it('creates staff with two-factor on, as viewer by default, and records it', async () => {
    const out = await run('create', 'with2fa@example.com');
    expect(out.code).toBe(0);
    expect(out.text).toMatch(/Created platform staff with2fa@example.com as viewer/);
    const rows = await staffRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ role: 'viewer', disabledAt: null });
    expect(await staffActions()).toEqual(['staff.created']);
  });

  it('takes a role and a note, and lists the staff', async () => {
    await run('create', 'WITH2FA@example.com', '--role', 'operator', '--note', 'on call');
    const out = await run('list');
    expect(out.code).toBe(0);
    expect(out.text).toMatch(/with2fa@example.com {2}operator {2}active/);
    expect(out.text).toMatch(/note: on call/);
  });

  it('refuses a user without two-factor', async () => {
    const out = await run('create', 'plain@example.com', '--role', 'operator');
    expect(out.code).toBe(1);
    expect(out.text).toMatch(/two-factor/);
    expect(await staffRows()).toHaveLength(0);
    expect(await staffActions()).toEqual([]);
  });

  it('refuses an unknown user, a bad role, a bad command and a duplicate', async () => {
    expect((await run('create', 'nobody@example.com')).code).toBe(1);
    const badRole = await run('create', 'with2fa@example.com', '--role', 'god');
    expect(badRole.code).toBe(1);
    expect(badRole.text).toMatch(/role must be one of/);
    expect((await run('frobnicate', 'with2fa@example.com')).code).toBe(1);
    expect((await run('create')).code).toBe(1);
    expect(await staffRows()).toHaveLength(0);

    expect((await run('create', 'with2fa@example.com')).code).toBe(0);
    const again = await run('create', 'with2fa@example.com');
    expect(again.code).toBe(1);
    expect(again.text).toMatch(/already staff/);
    expect(await staffRows()).toHaveLength(1);
  });

  it('disables and re-enables, each recorded', async () => {
    await run('create', 'with2fa@example.com', '--role', 'operator');

    const off = await run('disable', 'with2fa@example.com');
    expect(off.code).toBe(0);
    expect((await staffRows())[0]!.disabledAt).not.toBeNull();
    expect((await run('disable', 'with2fa@example.com')).text).toMatch(/already disabled/);

    const on = await run('enable', 'with2fa@example.com');
    expect(on.code).toBe(0);
    expect(on.text).toMatch(/operator/);
    expect((await staffRows())[0]!.disabledAt).toBeNull();

    expect(await staffActions()).toEqual(['staff.created', 'staff.disabled', 'staff.enabled']);
  });

  it('refuses to disable or enable somebody who is not staff', async () => {
    expect((await run('disable', 'with2fa@example.com')).code).toBe(1);
    expect((await run('enable', 'with2fa@example.com')).code).toBe(1);
  });

  it('refuses to re-enable staff who have since lost two-factor', async () => {
    await run('create', 'with2fa@example.com');
    await run('disable', 'with2fa@example.com');
    const user = await prisma.user.findUniqueOrThrow({ where: { email: 'with2fa@example.com' } });
    const secret = await prisma.twoFactorSecret.findUniqueOrThrow({ where: { userId: user.id } });
    await prisma.twoFactorSecret.update({ where: { userId: user.id }, data: { confirmedAt: null } });
    try {
      const out = await run('enable', 'with2fa@example.com');
      expect(out.code).toBe(1);
      expect((await staffRows())[0]!.disabledAt).not.toBeNull();
    } finally {
      await prisma.twoFactorSecret.update({ where: { userId: user.id }, data: { confirmedAt: secret.confirmedAt } });
    }
  });
});
