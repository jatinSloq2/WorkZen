import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { activityActions, createOrg, resetDatabase, signedInClient } from './helpers';
import { passwordLogin } from './security-helpers';

beforeEach(resetDatabase);

const CHROME_WIN =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';
const SAFARI_IOS =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';

type S = { id: string; device: string; ipAddress: string | null; current: boolean };

async function twoDevices(email = 'ada@example.com') {
  await signedInClient(email); // registers; its own session would count as a third device
  // Only this person's sessions: other people's sessions in the same test must survive.
  await prisma.session.deleteMany({ where: { user: { email } } });
  const a = await passwordLogin(email, undefined, CHROME_WIN);
  const b = await passwordLogin(email, undefined, SAFARI_IOS);
  return { a: a.c, b: b.c };
}
const list = async (c: Awaited<ReturnType<typeof twoDevices>>['a']) =>
  (await c.get('/auth/sessions').expect(200)).body.data.sessions as S[];

describe('listing', () => {
  it('shows the person’s active sessions with device, address and "this device"', async () => {
    const { a, b } = await twoDevices();
    const fromA = await list(a);
    expect(fromA).toHaveLength(2);
    expect(fromA.filter((s) => s.current)).toHaveLength(1);
    expect(fromA.find((s) => s.current)!.device).toBe('Chrome on Windows');
    expect(fromA.find((s) => !s.current)!.device).toBe('Safari on iOS');
    expect(fromA.every((s) => 'ipAddress' in s)).toBe(true);

    const fromB = await list(b);
    expect(fromB.find((s) => s.current)!.device).toBe('Safari on iOS');
  });

  it('never exposes a token hash, and leaves out revoked and expired sessions', async () => {
    const { a } = await twoDevices();
    const stored = await prisma.session.findMany();
    const body = JSON.stringify((await a.get('/auth/sessions')).body);
    for (const s of stored) expect(body).not.toContain(s.tokenHash);
    expect(body).not.toMatch(/tokenHash|token_hash/);

    const old = stored.find((s) => s.userAgent === SAFARI_IOS)!;
    await prisma.session.update({ where: { id: old.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await list(a)).toHaveLength(1);
  });

  it('needs a signed-in person and shows nobody else’s sessions', async () => {
    const { a } = await twoDevices('ada@example.com');
    await twoDevices('bob@example.com');
    expect((await list(a)).length).toBe(2);
    const anon = await passwordLogin('nobody@example.com');
    expect((await anon.c.get('/auth/sessions')).status).toBe(401);
  });
});

describe('revoking one', () => {
  it('rejects the revoked session on its very next request', async () => {
    const { a, b } = await twoDevices();
    const other = (await list(a)).find((s) => !s.current)!;
    expect((await b.get('/auth/me')).status).toBe(200);
    await a.delete(`/auth/sessions/${other.id}`).expect(200);
    expect((await b.get('/auth/me')).status).toBe(401);
    expect((await a.get('/auth/me')).status).toBe(200);
    expect(await list(a)).toHaveLength(1);
  });

  it('can end the current session, which signs this device out', async () => {
    const { a } = await twoDevices();
    const mine = (await list(a)).find((s) => s.current)!;
    await a.delete(`/auth/sessions/${mine.id}`).expect(200);
    expect((await a.get('/auth/me')).status).toBe(401);
  });

  it('answers 404 for another person’s session, a revoked one and nonsense', async () => {
    const { a } = await twoDevices('ada@example.com');
    const bob = await twoDevices('bob@example.com');
    const bobSession = (await list(bob.a)).find((s) => !s.current)!;

    expect((await a.delete(`/auth/sessions/${bobSession.id}`)).status).toBe(404);
    expect((await bob.b.get('/auth/me')).status).toBe(200); // untouched
    expect((await a.delete('/auth/sessions/not-an-id')).status).toBe(404);

    const other = (await list(a)).find((s) => !s.current)!;
    await a.delete(`/auth/sessions/${other.id}`).expect(200);
    expect((await a.delete(`/auth/sessions/${other.id}`)).status).toBe(404);
  });
});

describe('signing out everywhere else', () => {
  it('ends every other session at once and keeps this one', async () => {
    const { a, b } = await twoDevices();
    const c3 = await passwordLogin('ada@example.com', undefined, CHROME_WIN);
    const res = await a.post('/auth/sessions/revoke-others').expect(200);
    expect(res.body.data.revoked).toBe(2);
    expect((await b.get('/auth/me')).status).toBe(401);
    expect((await c3.c.get('/auth/me')).status).toBe(401);
    expect((await a.get('/auth/me')).status).toBe(200);
    expect(await list(a)).toHaveLength(1);
  });

  it('does not touch another person’s sessions', async () => {
    const { a } = await twoDevices('ada@example.com');
    const bob = await twoDevices('bob@example.com');
    await a.post('/auth/sessions/revoke-others').expect(200);
    expect((await bob.a.get('/auth/me')).status).toBe(200);
    expect((await bob.b.get('/auth/me')).status).toBe(200);
  });
});

describe('audit log', () => {
  it('records a revoked session and a sign-out-everywhere', async () => {
    const owner = await signedInClient('owner@example.com', 'Olive Owner');
    const org = await createOrg(owner);
    const second = await passwordLogin('owner@example.com');
    const third = await passwordLogin('owner@example.com');
    const sessions = (await owner.get('/auth/sessions')).body.data.sessions as S[];
    await owner.delete(`/auth/sessions/${sessions.find((s) => !s.current)!.id}`).expect(200);
    await owner.post('/auth/sessions/revoke-others').expect(200);
    expect(second.c).toBeTruthy();
    expect(third.c).toBeTruthy();
    const actions = await activityActions(org.id);
    expect(actions).toContain('security.session_revoked');
    expect(actions).toContain('security.sessions_revoked');
  });
});
