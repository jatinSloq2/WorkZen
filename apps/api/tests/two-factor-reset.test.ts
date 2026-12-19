import { beforeEach, describe, expect, it } from 'vitest';
import { hashToken } from '../src/lib/crypto';
import { prisma } from '../src/lib/prisma';
import { applyDue } from '../src/modules/two-factor-reset/two-factor-reset.service';
import {
  activityActions,
  addMember,
  createOrg,
  lastEmailTo,
  resetDatabase,
  signedInClient,
  tokenFrom,
  client,
  ORIGIN,
} from './helpers';
import { mailbox } from './fake-queues';
import { nextCode, passwordLogin, sessionCount, twoFactorUser } from './security-helpers';

/**
 * Phase 13B: an owner or admin starts a two-factor reset; it takes effect after a wait.
 * Tess has two-factor on and belongs to Acme (where Olive owns and Adam administers) and to Beta,
 * a second workspace run by Bea.
 */

beforeEach(resetDatabase);

async function setup() {
  const owner = await signedInClient('owner@example.com', 'Olive Owner');
  const org = await createOrg(owner, 'Acme Studio');
  const admin = await addMember(owner, org.id, 'admin@example.com', 'admin', 'Adam Admin');
  const admin2 = await addMember(owner, org.id, 'admin2@example.com', 'admin', 'Ada Admin');
  const manager = await addMember(owner, org.id, 'manager@example.com', 'manager', 'Mia Manager');
  const plain = await addMember(owner, org.id, 'plain@example.com', 'employee', 'Pat Plain'); // no two-factor
  const tess = await twoFactorUser('tess@example.com', 'Tess Factor');
  const tessMember = await addMember(owner, org.id, 'tess@example.com', 'employee', 'Tess Factor', tess.c);

  const bea = await signedInClient('bea@example.com', 'Bea Beta');
  const beta = await createOrg(bea, 'Beta Co');
  await addMember(bea, beta.id, 'tess@example.com', 'employee', 'Tess Factor', tess.c);

  const stranger = await signedInClient('stranger@example.com', 'Sam Stranger');
  const base = `/organizations/${org.id}`;
  const url = (memberId: string) => `${base}/members/${memberId}/two-factor-reset`;
  const ownerMember = await prisma.organizationMember.findFirstOrThrow({
    where: { organizationId: org.id, role: 'owner' },
  });
  return { owner, org, admin, admin2, manager, plain, tess, tessMember, bea, beta, stranger, base, url, ownerMember };
}
type S = Awaited<ReturnType<typeof setup>>;

const pending = (s: S) => prisma.twoFactorReset.findFirst({ where: { userId: s.tessMember.userId } });
const later = (row: { effectiveAt: Date }) => new Date(row.effectiveAt.getTime() + 60_000);
const ask = (s: S, who: { post: S['owner']['post'] } = s.owner) => who.post(s.url(s.tessMember.membershipId), {});

describe('who may start a reset', () => {
  it('lets the owner and an admin reset an ordinary member', async () => {
    const s = await setup();
    const res = await ask(s, s.owner).expect(201);
    expect(res.body.data.reset).toMatchObject({ status: 'pending', requestedBy: { name: 'Olive Owner' } });
    expect(JSON.stringify(res.body)).not.toMatch(/tokenHash|token_hash/);
    await s.owner.delete(s.url(s.tessMember.membershipId)).expect(200);
    await ask(s, s.admin.client).expect(201);
  });

  it('keeps admins away from admins and the owner, and lets the owner reset an admin', async () => {
    const s = await setup();
    await twoFactorFor(s, s.admin2.membershipId);
    await s.admin.client.post(s.url(s.admin2.membershipId), {}).expect(403);
    await s.admin.client.post(s.url(s.ownerMember.id), {}).expect(403);
    await s.admin2.client.post(s.url(s.admin.membershipId), {}).expect(403);
    const res = await s.owner.post(s.url(s.admin2.membershipId), {}).expect(201);
    expect(res.body.data.reset.status).toBe('pending');
  });

  it('refuses a reset of yourself, a member without two-factor, and everyone who is not owner or admin', async () => {
    const s = await setup();
    const self = await s.owner.post(s.url(s.ownerMember.id), {});
    expect(self.status).toBe(403);
    expect(self.body.code).toBe('RESET_SELF');
    const none = await s.owner.post(s.url(s.plain.membershipId), {});
    expect(none.status).toBe(409);
    expect(none.body.code).toBe('TWO_FACTOR_NOT_ENABLED');
    for (const who of [s.manager, s.plain, s.tessMember]) {
      await who.client.post(s.url(s.admin.membershipId), {}).expect(403);
      await who.client.get(s.url(s.admin.membershipId)).expect(403);
    }
    expect(await prisma.twoFactorReset.count()).toBe(0);
  });

  it('is closed to people from another organization', async () => {
    const s = await setup();
    // Bea owns Beta, where Tess is a member, but she cannot act on Acme's membership.
    await s.bea.post(s.url(s.tessMember.membershipId), {}).expect(404);
    await s.stranger.post(s.url(s.tessMember.membershipId), {}).expect(404);
    await s.stranger.get(s.url(s.tessMember.membershipId)).expect(404);
    await s.stranger.delete(s.url(s.tessMember.membershipId)).expect(404);
    expect(await prisma.twoFactorReset.count()).toBe(0);
  });

  it('refuses a second request while one is waiting', async () => {
    const s = await setup();
    await ask(s).expect(201);
    const again = await ask(s, s.admin.client);
    expect(again.status).toBe(409);
    expect(again.body.code).toBe('RESET_PENDING');
    expect(await prisma.twoFactorReset.count()).toBe(1);
  });
});

// A second admin needs two-factor for the owner-resets-admin case.
async function twoFactorFor(s: S, memberId: string) {
  const m = await prisma.organizationMember.findUniqueOrThrow({ where: { id: memberId }, include: { user: true } });
  await prisma.twoFactorSecret.create({
    data: { userId: m.userId, secretEncrypted: 'x', confirmedAt: new Date() },
  });
  expect(s.org.id).toBeTruthy();
}

describe('the email and the stored token', () => {
  it('tells the person who asked, when it takes effect, and gives a cancel link', async () => {
    const s = await setup();
    mailbox.length = 0;
    await ask(s).expect(201);
    const mail = lastEmailTo('tess@example.com')!;
    expect(mail.text).toContain('Olive Owner');
    expect(mail.text).toContain('Acme Studio');
    expect(mail.text).toContain('/two-factor-reset/cancel?token=');
    const token = tokenFrom(mail);
    const row = (await pending(s))!;
    expect(row.tokenHash).toBe(hashToken(token));
    expect(row.tokenHash).not.toBe(token);
    const hours = (row.effectiveAt.getTime() - row.createdAt.getTime()) / 3_600_000;
    expect(hours).toBeGreaterThan(47.9);
    expect(hours).toBeLessThan(48.1);
    // The token never shows up in what admins read back.
    const state = await s.owner.get(s.url(s.tessMember.membershipId)).expect(200);
    expect(JSON.stringify(state.body)).not.toContain(token);
    expect(state.body.data.reset).toMatchObject({ twoFactorEnabled: true, delayHours: 48 });
    expect(state.body.data.reset.pending.status).toBe('pending');
  });
});

describe('cancelling', () => {
  it('works once from the email link, with no sign-in', async () => {
    const s = await setup();
    mailbox.length = 0;
    await ask(s).expect(201);
    const token = tokenFrom(lastEmailTo('tess@example.com'));
    const anon = client();
    await anon.agent.post('/api/v1/two-factor-resets/cancel').set({ Origin: ORIGIN }).send({ token }).expect(200);
    expect((await pending(s))!.status).toBe('cancelled');
    const again = await anon.agent.post('/api/v1/two-factor-resets/cancel').set({ Origin: ORIGIN }).send({ token });
    expect(again.status).toBe(400);
    expect(again.body.code).toBe('INVALID_TOKEN');
    const unknown = await anon.agent
      .post('/api/v1/two-factor-resets/cancel')
      .set({ Origin: ORIGIN })
      .send({ token: 'z'.repeat(43) });
    expect(unknown.status).toBe(400);
    // The cancelled reset applies to nothing, and a new one can be started.
    expect((await applyDue(later((await pending(s))!))).applied).toBe(0);
    await ask(s).expect(201);
  });

  it('can be done by an owner or admin, and only when something is waiting', async () => {
    const s = await setup();
    const none = await s.owner.delete(s.url(s.tessMember.membershipId));
    expect(none.status).toBe(404);
    expect(none.body.code).toBe('NO_PENDING_RESET');
    await ask(s).expect(201);
    await s.admin.client.delete(s.url(s.tessMember.membershipId)).expect(200);
    expect((await pending(s))!.status).toBe('cancelled');
  });

  it('happens when the person signs in with their second factor', async () => {
    const s = await setup();
    await ask(s).expect(201);
    const { c, res } = await passwordLogin('tess@example.com');
    expect(res.body.data.challengeToken).toBeTruthy();
    await c.post('/auth/login/2fa', { challengeToken: res.body.data.challengeToken, code: nextCode(s.tess.secret) }).expect(200);
    expect((await pending(s))!.status).toBe('cancelled');
    expect(await activityActions(s.org.id)).toContain('security.two_factor_reset_cancelled');
  });
});

describe('the waiting period and the job', () => {
  it('changes nothing before the effective time', async () => {
    const s = await setup();
    await ask(s).expect(201);
    const row = (await pending(s))!;
    expect((await applyDue(new Date(row.effectiveAt.getTime() - 60_000))).applied).toBe(0);
    expect((await pending(s))!.status).toBe('pending');
    expect(await prisma.twoFactorSecret.count({ where: { userId: row.userId } })).toBe(1);
    const { res } = await passwordLogin('tess@example.com');
    expect(res.body.data.challengeToken).toBeTruthy(); // still asked for a code
  });

  it('applies due resets once: no secret, no recovery codes, no sessions, password-only sign-in, one email', async () => {
    const s = await setup();
    await ask(s).expect(201);
    const row = (await pending(s))!;
    expect(await sessionCount('tess@example.com')).toBeGreaterThan(0);
    mailbox.length = 0;

    expect((await applyDue(later(row))).applied).toBe(1);
    const done = (await pending(s))!;
    expect(done.status).toBe('applied');
    expect(done.appliedAt).not.toBeNull();
    expect(await prisma.twoFactorSecret.count({ where: { userId: row.userId } })).toBe(0);
    expect(await prisma.recoveryCode.count({ where: { userId: row.userId } })).toBe(0);
    expect(await sessionCount('tess@example.com')).toBe(0);
    await s.tess.c.get('/auth/me').expect(401);
    expect(mailbox.filter((m) => m.to === 'tess@example.com')).toHaveLength(1);

    const { res } = await passwordLogin('tess@example.com');
    expect(res.status).toBe(200);
    expect(res.body.data.user.email).toBe('tess@example.com');
    expect(res.body.data.challengeToken).toBeUndefined();

    // Running the job again does nothing, and nothing is mailed twice.
    mailbox.length = 0;
    expect((await applyDue(later(row))).applied).toBe(0);
    expect(mailbox).toHaveLength(0);
  });

  it('applies only the resets that are due', async () => {
    const s = await setup();
    await twoFactorFor(s, s.admin2.membershipId);
    await ask(s).expect(201);
    await s.owner.post(s.url(s.admin2.membershipId), {}).expect(201);
    const mine = (await pending(s))!;
    const other = await prisma.twoFactorReset.findFirstOrThrow({ where: { userId: { not: mine.userId } } });
    await prisma.twoFactorReset.update({
      where: { id: other.id },
      data: { effectiveAt: new Date(mine.effectiveAt.getTime() + 24 * 3_600_000) },
    });
    expect((await applyDue(later(mine))).applied).toBe(1);
    expect((await pending(s))!.status).toBe('applied');
    expect((await prisma.twoFactorReset.findUniqueOrThrow({ where: { id: other.id } })).status).toBe('pending');
  });

  it('allows a new reset after one was applied, but only for a person who has two-factor again', async () => {
    const s = await setup();
    await ask(s).expect(201);
    await applyDue(later((await pending(s))!));
    const res = await ask(s);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('TWO_FACTOR_NOT_ENABLED');
  });
});

describe('the audit log', () => {
  it('records requested, cancelled and applied in every organization the person belongs to', async () => {
    const s = await setup();
    await ask(s).expect(201);
    const row = (await pending(s))!;
    for (const org of [s.org, s.beta]) {
      expect(await activityActions(org.id)).toContain('security.two_factor_reset_requested');
    }
    // Only the workspace the request came from learns who asked.
    const entries = await prisma.activityLog.findMany({ where: { action: 'security.two_factor_reset_requested' } });
    const byOrg = Object.fromEntries(entries.map((e) => [e.organizationId, JSON.stringify(e.metadata)]));
    expect(byOrg[s.org.id]).toContain('Olive Owner');
    expect(byOrg[s.beta.id]).not.toContain('Olive Owner');
    expect(byOrg[s.beta.id]).not.toContain('Acme');
    expect(JSON.stringify(entries)).not.toContain(row.tokenHash);

    await s.owner.delete(s.url(s.tessMember.membershipId)).expect(200);
    await ask(s).expect(201);
    const second = await prisma.twoFactorReset.findFirstOrThrow({ where: { status: 'pending' } });
    await applyDue(later(second));
    for (const org of [s.org, s.beta]) {
      const actions = await activityActions(org.id);
      expect(actions).toContain('security.two_factor_reset_cancelled');
      expect(actions).toContain('security.two_factor_reset_applied');
      expect(actions.filter((a) => a === 'security.two_factor_reset_requested')).toHaveLength(2);
    }
  });

  it('records nothing in an organization the person does not belong to', async () => {
    const s = await setup();
    await ask(s).expect(201);
    const other = await createOrg(s.stranger, 'Elsewhere');
    expect(await activityActions(other.id)).not.toContain('security.two_factor_reset_requested');
  });
});
