import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { hashToken } from '../src/lib/crypto';
import { prisma } from '../src/lib/prisma';
import { hashRecoveryCode } from '../src/lib/secret-box';
import { normalizeRecoveryCode } from '../src/lib/recovery-codes';
import {
  PASSWORD,
  client,
  createOrg,
  lastEmailTo,
  activityActions,
  resetDatabase,
  signedInClient,
  tokenFrom,
} from './helpers';
import {
  enableTwoFactor,
  nextCode,
  passwordLogin,
  sessionCount,
  twoFactorUser,
  wrongCode,
} from './security-helpers';

beforeEach(resetDatabase);

const NEW_PASSWORD = 'a different long passphrase';

/** Password step then code step on a fresh client. */
async function fullLogin(email: string, code: string) {
  const { c, res } = await passwordLogin(email);
  expect(res.body.data.twoFactorRequired).toBe(true);
  const done = await c.post('/auth/login/2fa', { challengeToken: res.body.data.challengeToken, code });
  return { c, done };
}

describe('enrolment', () => {
  it('shows a secret and a link, activates only after a valid code, then shows ten recovery codes', async () => {
    const c = await signedInClient('tf@example.com');
    expect((await c.get('/auth/2fa')).body.data.twoFactor).toMatchObject({
      enabled: false,
      pending: false,
    });

    const start = await c.post('/auth/2fa/enroll', { password: PASSWORD }).expect(200);
    const { secret, otpauthUri, issuer } = start.body.data.enrollment;
    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(otpauthUri).toContain(`secret=${secret}`);
    expect(issuer).toBe('Workhuddle');
    expect((await c.get('/auth/2fa')).body.data.twoFactor).toMatchObject({
      enabled: false,
      pending: true,
    });

    // Not on yet: a wrong code leaves it off.
    const bad = await c.post('/auth/2fa/confirm', { code: wrongCode(secret) });
    expect(bad.status).toBe(400);
    expect(bad.body.code).toBe('INVALID_CODE');
    expect((await c.get('/auth/2fa')).body.data.twoFactor.enabled).toBe(false);

    const ok = await c.post('/auth/2fa/confirm', { code: nextCode(secret) }).expect(200);
    const codes: string[] = ok.body.data.recoveryCodes;
    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    expect((await c.get('/auth/2fa')).body.data.twoFactor).toMatchObject({
      enabled: true,
      pending: false,
      recoveryCodesRemaining: 10,
    });
  });

  it('needs the current password to start, and cannot be started twice', async () => {
    const c = await signedInClient('tf@example.com');
    const wrong = await c.post('/auth/2fa/enroll', { password: 'not the password' });
    expect(wrong.status).toBe(400);
    expect(wrong.body.code).toBe('INVALID_PASSWORD');
    expect((await c.post('/auth/2fa/enroll', {})).status).toBe(422);

    await enableTwoFactor(c);
    const again = await c.post('/auth/2fa/enroll', { password: PASSWORD });
    expect(again.status).toBe(409);
    expect(again.body.code).toBe('TWO_FACTOR_ALREADY_ENABLED');
  });

  it('refuses to confirm when nothing was started, and shows the codes only once', async () => {
    const c = await signedInClient('tf@example.com');
    expect((await c.post('/auth/2fa/confirm', { code: '123456' })).status).toBe(409);
    const { secret } = await enableTwoFactor(c);
    const twice = await c.post('/auth/2fa/confirm', { code: nextCode(secret) });
    expect(twice.status).toBe(409);
    expect(twice.body.data).toBeUndefined();
    // The status never carries the codes or the secret.
    expect(JSON.stringify((await c.get('/auth/2fa')).body)).not.toContain(secret);
  });

  it('needs a signed-in person', async () => {
    expect((await client().post('/auth/2fa/enroll', { password: PASSWORD })).status).toBe(401);
    expect((await client().get('/auth/2fa')).status).toBe(401);
  });

  it('stores the secret encrypted and the recovery codes hashed', async () => {
    const { secret, recoveryCodes, email } = await twoFactorUser();
    const user = await prisma.user.findUniqueOrThrow({ where: { email } });
    const row = await prisma.twoFactorSecret.findUniqueOrThrow({ where: { userId: user.id } });
    expect(row.secretEncrypted).not.toContain(secret);
    expect(row.secretEncrypted.startsWith('v1.')).toBe(true);
    expect(row.confirmedAt).not.toBeNull();

    const stored = await prisma.recoveryCode.findMany({ where: { userId: user.id } });
    expect(stored).toHaveLength(10);
    const plain = recoveryCodes.map((c) => normalizeRecoveryCode(c));
    for (const code of stored) {
      expect(code.codeHash).toMatch(/^[0-9a-f]{64}$/);
      expect(plain).not.toContain(code.codeHash);
    }
    expect(stored.map((c) => c.codeHash).sort()).toEqual(
      plain.map((c) => hashRecoveryCode(c)).sort(),
    );
  });

  it('signs out the person’s other sessions when it is turned on', async () => {
    await signedInClient('tf@example.com'); // first device
    const first = client();
    await first.post('/auth/login', { email: 'tf@example.com', password: PASSWORD }).expect(200);
    const second = client();
    await second.post('/auth/login', { email: 'tf@example.com', password: PASSWORD }).expect(200);

    await enableTwoFactor(second);
    expect((await first.get('/auth/me')).status).toBe(401);
    expect((await second.get('/auth/me')).status).toBe(200);
    expect(await sessionCount('tf@example.com')).toBe(1);
  });
});

describe('signing in', () => {
  it('does not create a session for a correct password alone', async () => {
    const { email } = await twoFactorUser();
    await prisma.session.deleteMany();

    const { c, res } = await passwordLogin(email);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ twoFactorRequired: true });
    expect(res.body.data.user).toBeUndefined();
    expect(res.body.data.challengeToken.length).toBeGreaterThan(20);
    expect(res.headers['set-cookie']).toBeUndefined();
    expect(await prisma.session.count()).toBe(0);
    expect((await c.get('/auth/me')).status).toBe(401);
  });

  it('keeps only a hash of the challenge token, and it lives five minutes', async () => {
    const { email } = await twoFactorUser();
    const { res } = await passwordLogin(email);
    const token = res.body.data.challengeToken as string;
    const row = await prisma.twoFactorChallenge.findFirstOrThrow({
      where: { tokenHash: hashToken(token) },
    });
    expect(row.tokenHash).not.toBe(token);
    const lifetime = row.expiresAt.getTime() - row.createdAt.getTime();
    expect(lifetime).toBeGreaterThan(4.9 * 60_000);
    expect(lifetime).toBeLessThanOrEqual(5 * 60_000 + 1000);
    expect(new Date(res.body.data.expiresAt).getTime()).toBe(row.expiresAt.getTime());
  });

  it('completes with a valid code and creates exactly one session', async () => {
    const { email, secret } = await twoFactorUser();
    await prisma.session.deleteMany();
    const { c, done } = await fullLogin(email, nextCode(secret));
    expect(done.status).toBe(200);
    expect(done.body.data.user.email).toBe(email);
    expect(await prisma.session.count()).toBe(1);
    expect((await c.get('/auth/me')).status).toBe(200);
  });

  it('accepts a code typed with a space', async () => {
    const { email, secret } = await twoFactorUser();
    const code = nextCode(secret);
    const { done } = await fullLogin(email, `${code.slice(0, 3)} ${code.slice(3)}`);
    expect(done.status).toBe(200);
  });

  it('refuses a wrong code and creates no session', async () => {
    const { email, secret } = await twoFactorUser();
    await prisma.session.deleteMany();
    const { c, done } = await fullLogin(email, wrongCode(secret));
    expect(done.status).toBe(401);
    expect(done.body.code).toBe('INVALID_CODE');
    expect(await prisma.session.count()).toBe(0);
    expect((await c.get('/auth/me')).status).toBe(401);
  });

  it('refuses an unknown, malformed, used or expired challenge', async () => {
    const { email, secret } = await twoFactorUser();
    const anon = client();
    const unknown = await anon.post('/auth/login/2fa', {
      challengeToken: 'x'.repeat(43),
      code: nextCode(secret),
    });
    expect(unknown.status).toBe(401);
    expect(unknown.body.code).toBe('INVALID_CHALLENGE');
    expect((await anon.post('/auth/login/2fa', { code: '123456' })).status).toBe(422);

    const { res } = await passwordLogin(email);
    const token = res.body.data.challengeToken as string;
    await prisma.twoFactorChallenge.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    const expired = await anon.post('/auth/login/2fa', { challengeToken: token, code: nextCode(secret) });
    expect(expired.body.code).toBe('INVALID_CHALLENGE');

    const fresh = await passwordLogin(email);
    const freshToken = fresh.res.body.data.challengeToken as string;
    await fresh.c.post('/auth/login/2fa', { challengeToken: freshToken, code: nextCode(secret) }).expect(200);
    const reused = await anon.post('/auth/login/2fa', { challengeToken: freshToken, code: nextCode(secret) });
    expect(reused.body.code).toBe('INVALID_CHALLENGE');
  });

  it('does not let a challenge from one person be finished with another person’s code', async () => {
    const a = await twoFactorUser('a@example.com', 'Ann');
    const b = await twoFactorUser('b@example.com', 'Bob');
    await prisma.session.deleteMany();
    const { c, res } = await passwordLogin(a.email);
    const done = await c.post('/auth/login/2fa', {
      challengeToken: res.body.data.challengeToken,
      code: nextCode(b.secret),
    });
    expect(done.status).toBe(401);
    expect(await prisma.session.count()).toBe(0);
  });

  it('refuses the same code twice (replay), even on a new challenge', async () => {
    const { email, secret } = await twoFactorUser();
    const code = nextCode(secret);
    expect((await fullLogin(email, code)).done.status).toBe(200);
    const replay = await fullLogin(email, code);
    expect(replay.done.status).toBe(401);
    expect(replay.done.body.errors.code[0]).toMatch(/already used/i);
    // The next step's code works.
    expect((await fullLogin(email, nextCode(secret))).done.status).toBe(200);
  });

  it('refuses a replay when two requests carry the same code at once', async () => {
    const { email, secret } = await twoFactorUser();
    const code = nextCode(secret);
    const first = await passwordLogin(email);
    const second = await passwordLogin(email);
    const results = await Promise.all(
      [first, second].map(({ c, res }) =>
        c.post('/auth/login/2fa', { challengeToken: res.body.data.challengeToken, code }),
      ),
    );
    expect(results.map((r) => r.status).sort()).toEqual([200, 401]);
  });

  it('accepts a code one step either side of now, not two', async () => {
    const { email, secret } = await twoFactorUser();
    const { totpAt } = await import('../src/lib/totp');
    const { clock } = await import('../src/lib/clock');
    nextCode(secret); // moves the shared clock on, clear of the enrolment code
    const now = clock.now();
    const ahead = await fullLogin(email, totpAt(secret, now + 30_000));
    expect(ahead.done.status).toBe(200);
    const twoBehind = await fullLogin(email, totpAt(secret, now - 90_000));
    expect(twoBehind.done.status).toBe(401);
  });

  it('is rate limited: five wrong codes lock the person out, and a right code is refused while locked', async () => {
    const { email, secret } = await twoFactorUser();
    await prisma.session.deleteMany();
    const statuses: number[] = [];
    for (let i = 0; i < 5; i++) {
      statuses.push((await fullLogin(email, wrongCode(secret))).done.status);
    }
    expect(statuses).toEqual([401, 401, 401, 401, 429]);

    const locked = await fullLogin(email, nextCode(secret));
    expect(locked.done.status).toBe(429);
    expect(locked.done.body.code).toBe('TWO_FACTOR_LOCKED');
    expect(await prisma.session.count()).toBe(0);

    // The lock ends on its own.
    await prisma.twoFactorSecret.updateMany({ data: { lockedUntil: new Date(Date.now() - 1000) } });
    expect((await fullLogin(email, nextCode(secret))).done.status).toBe(200);
  });

  it('limits attempts on one challenge, so a challenge cannot be ground down', async () => {
    const { email, secret } = await twoFactorUser();
    const { c, res } = await passwordLogin(email);
    const token = res.body.data.challengeToken as string;
    await prisma.twoFactorChallenge.updateMany({ data: { attempts: 5 } });
    const done = await c.post('/auth/login/2fa', { challengeToken: token, code: nextCode(secret) });
    expect(done.status).toBe(401);
    expect(done.body.code).toBe('INVALID_CHALLENGE');
  });

  it('also rate limits by address on the sign-in code endpoint', async () => {
    const limited = createApp({ rateLimit: { enabled: true, store: 'memory' } });
    const c = client(limited);
    let last = 0;
    for (let i = 0; i < 31; i++) {
      last = (await c.post('/auth/login/2fa', { challengeToken: 'y'.repeat(43), code: '123456' })).status;
    }
    expect(last).toBe(429);
  });
});

describe('recovery codes at sign-in', () => {
  it('work, once', async () => {
    const { email, recoveryCodes } = await twoFactorUser();
    const first = await fullLogin(email, recoveryCodes[0]!);
    expect(first.done.status).toBe(200);
    const again = await fullLogin(email, recoveryCodes[0]!);
    expect(again.done.status).toBe(401);
    // Other codes still work, in any case and with or without the dash.
    const second = await fullLogin(email, recoveryCodes[1]!.toUpperCase().replace('-', ' '));
    expect(second.done.status).toBe(200);
    const status = (await first.c.get('/auth/2fa')).body.data.twoFactor;
    expect(status.recoveryCodesRemaining).toBe(8);
  });

  it('can be spent exactly once even when two requests race', async () => {
    const { email, recoveryCodes } = await twoFactorUser();
    const code = recoveryCodes[3]!;
    const a = await passwordLogin(email);
    const b = await passwordLogin(email);
    const results = await Promise.all(
      [a, b].map(({ c, res }) =>
        c.post('/auth/login/2fa', { challengeToken: res.body.data.challengeToken, code }),
      ),
    );
    expect(results.map((r) => r.status).sort()).toEqual([200, 401]);
    const spent = await prisma.recoveryCode.count({
      where: { codeHash: hashRecoveryCode(normalizeRecoveryCode(code)), usedAt: { not: null } },
    });
    expect(spent).toBe(1);
  });

  it('can be spent exactly once even when one challenge is submitted twice at once', async () => {
    const { email, recoveryCodes } = await twoFactorUser();
    const { c, res } = await passwordLogin(email);
    const body = { challengeToken: res.body.data.challengeToken, code: recoveryCodes[5]! };
    const results = await Promise.all([c.post('/auth/login/2fa', body), c.post('/auth/login/2fa', body)]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 401]);
  });

  it('are refused when wrong, malformed or from someone else', async () => {
    const a = await twoFactorUser('a@example.com', 'Ann');
    const b = await twoFactorUser('b@example.com', 'Bob');
    expect((await fullLogin(a.email, 'abcde-23456')).done.status).toBe(401);
    expect((await fullLogin(a.email, b.recoveryCodes[0]!)).done.status).toBe(401);
    expect((await fullLogin(a.email, 'not a code at all')).done.status).toBe(401);
  });

  it('are written to the audit log when used', async () => {
    const owner = await signedInClient('owner@example.com', 'Olive Owner');
    const org = await createOrg(owner);
    const { secret, recoveryCodes } = await enableTwoFactor(owner);
    expect(secret).toBeTruthy();
    await fullLogin('owner@example.com', recoveryCodes[0]!);
    expect(await activityActions(org.id)).toContain('security.recovery_code_used');
  });
});

describe('disabling and regenerating', () => {
  it('need the current password and a valid code', async () => {
    const { c, secret } = await twoFactorUser();

    const noCode = await c.post('/auth/2fa/disable', { password: PASSWORD });
    expect(noCode.status).toBe(422);
    const noPassword = await c.post('/auth/2fa/disable', { code: nextCode(secret) });
    expect(noPassword.status).toBe(422);
    const wrongPassword = await c.post('/auth/2fa/disable', {
      password: 'nope nope nope',
      code: nextCode(secret),
    });
    expect(wrongPassword.status).toBe(400);
    expect(wrongPassword.body.code).toBe('INVALID_PASSWORD');
    const wrongCodeRes = await c.post('/auth/2fa/disable', { password: PASSWORD, code: wrongCode(secret) });
    expect(wrongCodeRes.status).toBe(401);
    expect((await c.get('/auth/2fa')).body.data.twoFactor.enabled).toBe(true);

    await c.post('/auth/2fa/disable', { password: PASSWORD, code: nextCode(secret) }).expect(200);
    expect((await c.get('/auth/2fa')).body.data.twoFactor.enabled).toBe(false);
  });

  it('regenerating also needs both, replaces every old code and shows ten new ones once', async () => {
    const { c, secret, recoveryCodes, email } = await twoFactorUser();
    expect((await c.post('/auth/2fa/recovery-codes', { password: PASSWORD })).status).toBe(422);
    expect(
      (await c.post('/auth/2fa/recovery-codes', { password: 'nope nope nope', code: nextCode(secret) })).status,
    ).toBe(400);
    expect(
      (await c.post('/auth/2fa/recovery-codes', { password: PASSWORD, code: wrongCode(secret) })).status,
    ).toBe(401);

    const res = await c
      .post('/auth/2fa/recovery-codes', { password: PASSWORD, code: nextCode(secret) })
      .expect(200);
    const fresh: string[] = res.body.data.recoveryCodes;
    expect(fresh).toHaveLength(10);
    expect(fresh.filter((code) => recoveryCodes.includes(code))).toEqual([]);

    expect((await fullLogin(email, recoveryCodes[0]!)).done.status).toBe(401);
    expect((await fullLogin(email, fresh[0]!)).done.status).toBe(200);
  });

  it('can use a recovery code as the second proof, and that code is spent', async () => {
    const { c, recoveryCodes } = await twoFactorUser();
    await c.post('/auth/2fa/disable', { password: PASSWORD, code: recoveryCodes[0]! }).expect(200);
    expect((await c.get('/auth/2fa')).body.data.twoFactor.enabled).toBe(false);
  });

  it('turning it off signs out the other sessions, removes the data, and sign-in is a password again', async () => {
    const { c, secret, email } = await twoFactorUser();
    const { done, c: other } = await fullLogin(email, nextCode(secret));
    expect(done.status).toBe(200);

    await c.post('/auth/2fa/disable', { password: PASSWORD, code: nextCode(secret) }).expect(200);
    expect((await other.get('/auth/me')).status).toBe(401);
    expect((await c.get('/auth/me')).status).toBe(200);

    const user = await prisma.user.findUniqueOrThrow({ where: { email } });
    expect(await prisma.twoFactorSecret.count({ where: { userId: user.id } })).toBe(0);
    expect(await prisma.recoveryCode.count({ where: { userId: user.id } })).toBe(0);

    const { res } = await passwordLogin(email);
    expect(res.body.data.user.email).toBe(email);
    expect(res.body.data.twoFactorRequired).toBeUndefined();
  });

  it('is refused when two-factor is not on', async () => {
    const c = await signedInClient('tf@example.com');
    const res = await c.post('/auth/2fa/disable', { password: PASSWORD, code: '123456' });
    expect(res.status).toBe(409);
    expect((await c.post('/auth/2fa/recovery-codes', { password: PASSWORD, code: '123456' })).status).toBe(409);
  });

  it('is rate limited for password guessing', async () => {
    const limited = createApp({ rateLimit: { enabled: true, store: 'memory' } });
    await signedInClient('tf@example.com');
    const c = client(limited);
    await c.post('/auth/login', { email: 'tf@example.com', password: PASSWORD }).expect(200);
    let last = 0;
    for (let i = 0; i < 21; i++) last = (await c.post('/auth/2fa/enroll', { password: 'wrong wrong' })).status;
    expect(last).toBe(429);
  });
});

describe('password reset', () => {
  it('does not bypass the second factor', async () => {
    const { email, secret } = await twoFactorUser();
    const anon = client();
    await anon.post('/auth/forgot-password', { email }).expect(200);
    const token = tokenFrom(lastEmailTo(email));
    await anon.post('/auth/reset-password', { token, password: NEW_PASSWORD }).expect(200);

    // The reset signs nobody in...
    expect((await anon.get('/auth/me')).status).toBe(401);
    // ...and the new password alone still gets no session.
    const { c, res } = await passwordLogin(email, NEW_PASSWORD);
    expect(res.body.data.twoFactorRequired).toBe(true);
    expect(res.body.data.user).toBeUndefined();
    expect((await c.get('/auth/me')).status).toBe(401);
    expect(await sessionCount(email)).toBe(0);

    const done = await c.post('/auth/login/2fa', {
      challengeToken: res.body.data.challengeToken,
      code: nextCode(secret),
    });
    expect(done.status).toBe(200);
    expect((await c.get('/auth/me')).status).toBe(200);
  });

  it('drops a sign-in that was half finished before the reset', async () => {
    const { email, secret } = await twoFactorUser();
    const before = await passwordLogin(email);
    const anon = client();
    await anon.post('/auth/forgot-password', { email }).expect(200);
    await anon
      .post('/auth/reset-password', { token: tokenFrom(lastEmailTo(email)), password: NEW_PASSWORD })
      .expect(200);
    const done = await before.c.post('/auth/login/2fa', {
      challengeToken: before.res.body.data.challengeToken,
      code: nextCode(secret),
    });
    expect(done.status).toBe(401);
    expect(done.body.code).toBe('INVALID_CHALLENGE');
  });
});

describe('audit log', () => {
  it('records turning it on, regenerating and turning it off, without any secret', async () => {
    const owner = await signedInClient('owner@example.com', 'Olive Owner');
    const org = await createOrg(owner);
    const { secret, recoveryCodes } = await enableTwoFactor(owner);
    await owner.post('/auth/2fa/recovery-codes', { password: PASSWORD, code: nextCode(secret) }).expect(200);
    await owner.post('/auth/2fa/disable', { password: PASSWORD, code: nextCode(secret) }).expect(200);

    const actions = await activityActions(org.id);
    expect(actions).toEqual(
      expect.arrayContaining([
        'security.two_factor_enabled',
        'security.recovery_codes_regenerated',
        'security.two_factor_disabled',
      ]),
    );

    const rows = JSON.stringify(await prisma.activityLog.findMany({ where: { organizationId: org.id } }));
    expect(rows).not.toContain(secret);
    for (const code of recoveryCodes) expect(rows).not.toContain(code);
    expect(rows).not.toMatch(/passwordHash|tokenHash|secretEncrypted/);
  });

  it('is written once for each workspace the person belongs to, as their own membership', async () => {
    const owner = await signedInClient('owner@example.com', 'Olive Owner');
    const one = await createOrg(owner, 'One');
    const two = await createOrg(owner, 'Two');
    await enableTwoFactor(owner);
    for (const org of [one, two]) {
      const rows = await prisma.activityLog.findMany({
        where: { organizationId: org.id, action: 'security.two_factor_enabled' },
      });
      expect(rows).toHaveLength(1);
      expect(rows[0]!.resourceType).toBe('member');
      expect(rows[0]!.actorId).not.toBeNull();
    }
  });
});
