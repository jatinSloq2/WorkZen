import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { hashToken } from '../src/lib/crypto';
import { prisma } from '../src/lib/prisma';
import { purgeExpiredAuthRecords } from '../src/jobs/cleanup';
import { createApp } from '../src/app';
import { mailbox } from './fake-queues';
import {
  ORIGIN,
  PASSWORD,
  app,
  client,
  lastEmailTo,
  registerAndVerify,
  resetDatabase,
  signedInClient,
  tokenFrom,
} from './helpers';

const HOUR = 60 * 60 * 1000;
beforeEach(resetDatabase);

describe('register', () => {
  it('creates an unverified user, hashes the password and emails a link', async () => {
    const c = client();
    await c
      .post('/auth/register', { name: 'Ada', email: 'Ada@Example.com ', password: PASSWORD })
      .expect(201);

    const user = await prisma.user.findUniqueOrThrow({ where: { email: 'ada@example.com' } });
    expect(user.emailVerifiedAt).toBeNull();
    expect(user.passwordHash).not.toContain(PASSWORD);
    expect(user.passwordHash.startsWith('$argon2id$')).toBe(true);

    const email = lastEmailTo('ada@example.com');
    expect(email?.subject).toMatch(/confirm/i);
    const stored = await prisma.emailVerification.findFirstOrThrow({ where: { userId: user.id } });
    expect(stored.tokenHash).toBe(hashToken(tokenFrom(email))); // only the hash is stored
  });

  it('answers the same for an address that is already registered', async () => {
    await registerAndVerify('ada@example.com');
    mailbox.length = 0;
    const res = await client().post('/auth/register', {
      name: 'Other',
      email: 'ada@example.com',
      password: PASSWORD,
    });
    expect(res.status).toBe(201);
    expect(await prisma.user.count()).toBe(1);
    expect(lastEmailTo('ada@example.com')?.subject).toMatch(/already have an account/i);
  });

  it('rejects weak input with field errors', async () => {
    const res = await client().post('/auth/register', {
      name: '',
      email: 'nope',
      password: 'short',
    });
    expect(res.status).toBe(422);
    expect(res.body).toMatchObject({ success: false, code: 'VALIDATION_FAILED' });
    expect(Object.keys(res.body.errors).sort()).toEqual(['email', 'name', 'password']);
  });
});

describe('email verification', () => {
  it('works once, then the link is dead', async () => {
    const c = client();
    await c.post('/auth/register', { name: 'Ada', email: 'ada@example.com', password: PASSWORD });
    const token = tokenFrom(lastEmailTo('ada@example.com'));
    await c.post('/auth/verify-email', { token }).expect(200);
    expect((await c.post('/auth/verify-email', { token })).body.code).toBe('INVALID_TOKEN');
  });

  it('rejects expired and made-up tokens', async () => {
    const c = client();
    await c.post('/auth/register', { name: 'Ada', email: 'ada@example.com', password: PASSWORD });
    const token = tokenFrom(lastEmailTo('ada@example.com'));
    await prisma.emailVerification.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await c.post('/auth/verify-email', { token })).status).toBe(400);
    expect((await c.post('/auth/verify-email', { token: 'x'.repeat(43) })).status).toBe(400);
  });

  it('resend replaces the old link and says nothing about unknown addresses', async () => {
    const c = client();
    await c.post('/auth/register', { name: 'Ada', email: 'ada@example.com', password: PASSWORD });
    const first = tokenFrom(lastEmailTo('ada@example.com'));
    await c.post('/auth/resend-verification', { email: 'ada@example.com' }).expect(200);
    const second = tokenFrom(lastEmailTo('ada@example.com'));
    expect(second).not.toBe(first);
    expect((await c.post('/auth/verify-email', { token: first })).status).toBe(400);
    await c.post('/auth/verify-email', { token: second }).expect(200);

    const before = mailbox.length;
    await c.post('/auth/resend-verification', { email: 'ghost@example.com' }).expect(200);
    expect(mailbox.length).toBe(before);
  });
});

describe('login and sessions', () => {
  it('refuses unverified accounts only after the password is right', async () => {
    const c = client();
    await c.post('/auth/register', { name: 'Ada', email: 'ada@example.com', password: PASSWORD });
    expect(
      (await c.post('/auth/login', { email: 'ada@example.com', password: 'wrong-password' })).body
        .code,
    ).toBe('INVALID_CREDENTIALS');
    expect(
      (await c.post('/auth/login', { email: 'ada@example.com', password: PASSWORD })).body.code,
    ).toBe('EMAIL_NOT_VERIFIED');
  });

  it('gives the same error for a wrong password and an unknown user', async () => {
    await registerAndVerify();
    const wrong = await client().post('/auth/login', {
      email: 'ada@example.com',
      password: 'wrong-password',
    });
    const unknown = await client().post('/auth/login', {
      email: 'ghost@example.com',
      password: 'wrong-password',
    });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.body).toEqual(unknown.body);
  });

  it('sets an HTTP-only cookie and stores only its hash', async () => {
    await registerAndVerify();
    const c = client();
    const res = await c
      .post('/auth/login', { email: 'ada@example.com', password: PASSWORD })
      .expect(200);
    expect(res.body.data.user).not.toHaveProperty('passwordHash');

    const cookie = String(res.headers['set-cookie']);
    expect(cookie).toMatch(/wp_session=/);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);

    const raw = /wp_session=([^;]+)/.exec(cookie)![1]!;
    const session = await prisma.session.findFirstOrThrow();
    expect(session.tokenHash).toBe(hashToken(raw));
    expect(session.tokenHash).not.toBe(raw);

    const me = await c.get('/auth/me').expect(200);
    expect(me.body.data.user.email).toBe('ada@example.com');
    expect(me.body.data.user.emailVerifiedAt).not.toBeNull();
  });

  it('stores timestamps in UTC regardless of the server time zone', async () => {
    const c = await signedInClient();
    void c;
    const session = await prisma.session.findFirstOrThrow();
    const days = (session.expiresAt.getTime() - session.createdAt.getTime()) / (24 * HOUR);
    expect(days).toBeGreaterThan(29.9);
    expect(days).toBeLessThan(30.1);
    expect(Math.abs(session.createdAt.getTime() - Date.now())).toBeLessThan(60_000);
  });

  it('rejects requests with no session, a forged cookie, a revoked session and an expired session', async () => {
    expect((await client().get('/auth/me')).status).toBe(401);
    expect(
      (await client().agent.get('/api/v1/auth/me').set('Cookie', 'wp_session=forged')).status,
    ).toBe(401);

    const c = await signedInClient();
    await c.get('/auth/me').expect(200);

    await prisma.session.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await c.get('/auth/me')).status).toBe(401);

    await prisma.session.updateMany({
      data: { expiresAt: new Date(Date.now() + HOUR), revokedAt: new Date() },
    });
    expect((await c.get('/auth/me')).status).toBe(401);
  });

  it('logout revokes the session server-side, so the old cookie is useless', async () => {
    await registerAndVerify();
    const c = client();
    const login = await c
      .post('/auth/login', { email: 'ada@example.com', password: PASSWORD })
      .expect(200);
    const cookie = String(login.headers['set-cookie']).split(';')[0]!;

    await client().agent.get('/api/v1/auth/me').set('Cookie', cookie).expect(200);
    await c.post('/auth/logout').expect(200);
    expect((await prisma.session.findFirstOrThrow()).revokedAt).not.toBeNull();
    expect((await c.get('/auth/me')).status).toBe(401);

    // Replaying the cookie someone copied before logout fails too.
    expect((await client().agent.get('/api/v1/auth/me').set('Cookie', cookie)).status).toBe(401);
  });
});

describe('password reset', () => {
  it('does not reveal whether an address has an account', async () => {
    await registerAndVerify();
    mailbox.length = 0;
    const known = await client().post('/auth/forgot-password', { email: 'ada@example.com' });
    const unknown = await client().post('/auth/forgot-password', { email: 'ghost@example.com' });
    expect(known.status).toBe(200);
    expect(known.body).toEqual(unknown.body);
    expect(mailbox.map((m) => m.to)).toEqual(['ada@example.com']);
  });

  it('resets once, signs out every device and rejects reuse', async () => {
    const signedIn = await signedInClient();
    const c = client();
    await c.post('/auth/forgot-password', { email: 'ada@example.com' });
    const token = tokenFrom(lastEmailTo('ada@example.com'));

    await c.post('/auth/reset-password', { token, password: 'a brand new passphrase' }).expect(200);
    expect((await signedIn.get('/auth/me')).status).toBe(401);

    const reuse = await c.post('/auth/reset-password', { token, password: 'another passphrase!' });
    expect(reuse.status).toBe(400);
    expect(reuse.body.code).toBe('INVALID_TOKEN');

    expect(
      (await client().post('/auth/login', { email: 'ada@example.com', password: PASSWORD })).status,
    ).toBe(401);
    await client()
      .post('/auth/login', { email: 'ada@example.com', password: 'a brand new passphrase' })
      .expect(200);
  });

  it('rejects expired links and invalidates older ones when a new one is requested', async () => {
    await registerAndVerify();
    const c = client();
    await c.post('/auth/forgot-password', { email: 'ada@example.com' });
    const first = tokenFrom(lastEmailTo('ada@example.com'));
    await c.post('/auth/forgot-password', { email: 'ada@example.com' });
    const second = tokenFrom(lastEmailTo('ada@example.com'));
    expect(
      (await c.post('/auth/reset-password', { token: first, password: 'a brand new passphrase' }))
        .status,
    ).toBe(400);

    await prisma.passwordReset.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(
      (await c.post('/auth/reset-password', { token: second, password: 'a brand new passphrase' }))
        .status,
    ).toBe(400);
  });

  it('only one of two simultaneous uses of a link succeeds', async () => {
    await registerAndVerify();
    await client().post('/auth/forgot-password', { email: 'ada@example.com' });
    const token = tokenFrom(lastEmailTo('ada@example.com'));
    const results = await Promise.all(
      [0, 1].map((i) =>
        client().post('/auth/reset-password', { token, password: `new passphrase ${i} here` }),
      ),
    );
    expect(results.map((r) => r.status).sort()).toEqual([200, 400]);
  });
});

describe('profile and change password', () => {
  it('updates the name', async () => {
    const c = await signedInClient();
    const res = await c.patch('/auth/me', { name: '  Ada King  ' }).expect(200);
    expect(res.body.data.user.name).toBe('Ada King');
    expect((await c.patch('/auth/me', { name: '' })).status).toBe(422);
  });

  it('requires the current password and signs out other devices but not this one', async () => {
    const here = await signedInClient();
    const other = client();
    await other.post('/auth/login', { email: 'ada@example.com', password: PASSWORD }).expect(200);

    const wrong = await here.post('/auth/change-password', {
      currentPassword: 'nope-nope-nope',
      newPassword: 'a brand new passphrase',
    });
    expect(wrong.status).toBe(400);
    expect(wrong.body.errors.currentPassword).toBeDefined();

    await here
      .post('/auth/change-password', {
        currentPassword: PASSWORD,
        newPassword: 'a brand new passphrase',
      })
      .expect(200);
    expect((await here.get('/auth/me')).status).toBe(200);
    expect((await other.get('/auth/me')).status).toBe(401);
  });
});

describe('cross-site request protection', () => {
  it('refuses a foreign Origin', async () => {
    const res = await client()
      .agent.post('/api/v1/auth/login')
      .set('Origin', 'https://evil.example')
      .send({ email: 'a@b.co', password: 'x' });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('CSRF_ORIGIN');
  });

  it('refuses a cookie-bearing request with no Origin, but allows GETs', async () => {
    const c = await signedInClient();
    expect((await c.agent.post('/api/v1/auth/logout').send({})).status).toBe(403);
    expect((await c.agent.get('/api/v1/auth/me')).status).toBe(200);
    expect((await c.agent.post('/api/v1/auth/logout').set('Origin', ORIGIN).send({})).status).toBe(
      200,
    );
  });
});

describe('rate limits', () => {
  it('blocks repeated login attempts for the same address', async () => {
    const limited = createApp({ rateLimit: { enabled: true, store: 'memory' } });
    const c = client(limited);
    const statuses: number[] = [];
    for (let i = 0; i < 12; i++) {
      statuses.push(
        (await c.post('/auth/login', { email: 'ada@example.com', password: 'wrong-password' }))
          .status,
      );
    }
    expect(statuses.slice(0, 10).every((s) => s === 401)).toBe(true);
    expect(statuses.slice(10)).toEqual([429, 429]);
    // A different address from the same IP has its own budget.
    expect(
      (await c.post('/auth/login', { email: 'bob@example.com', password: 'wrong-password' }))
        .status,
    ).toBe(401);
  });
});

describe('platform basics', () => {
  it('health endpoints respond', async () => {
    await client().get('/health').expect(200);
    await client().get('/health/ready').expect(200);
  });

  it('returns the standard error shape for unknown routes and bad JSON', async () => {
    const missing = await client().get('/nope');
    expect(missing.status).toBe(404);
    expect(missing.body).toMatchObject({ success: false, code: 'NOT_FOUND' });
    const bad = await request(app)
      .post('/api/v1/auth/login')
      .set('Origin', ORIGIN)
      .set('Content-Type', 'application/json')
      .send('{oops');
    expect(bad.status).toBe(400);
    expect(bad.body.code).toBe('INVALID_JSON');
  });

  it('purges auth records that have been dead for over a week', async () => {
    await signedInClient();
    const old = new Date(Date.now() - 8 * 24 * HOUR);
    await prisma.session.updateMany({ data: { expiresAt: old } });
    await prisma.emailVerification.updateMany({ data: { usedAt: old } });
    const counts = await purgeExpiredAuthRecords();
    expect(counts.sessions).toBe(1);
    expect(counts.verifications).toBe(1);
    expect(await prisma.user.count()).toBe(1);
  });
});
