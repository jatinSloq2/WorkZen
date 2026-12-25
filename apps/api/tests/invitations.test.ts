import { beforeEach, describe, expect, it } from 'vitest';
import { hashToken } from '../src/lib/crypto';
import { prisma } from '../src/lib/prisma';
import {
  activityActions,
  addMember,
  client,
  createOrg,
  lastEmailTo,
  resetDatabase,
  signedInClient,
  tokenFrom,
} from './helpers';

beforeEach(resetDatabase);

const invPath = (orgId: string, rest = '') => `/organizations/${orgId}/invitations${rest}`;
const DAY = 24 * 60 * 60 * 1000;

async function setup() {
  const owner = await signedInClient('owner@example.com', 'Olive Owner');
  const org = await createOrg(owner, 'Acme Studio');
  return { owner, org };
}

describe('invite', () => {
  it('emails a single-use link and stores only its hash', async () => {
    const { owner, org } = await setup();
    const res = await owner.post(invPath(org.id), { email: 'New@Example.com ', role: 'employee' });
    expect(res.status).toBe(201);
    expect(res.body.data.invitation).toMatchObject({
      email: 'new@example.com',
      role: 'employee',
      status: 'pending',
      invitedBy: { name: 'Olive Owner' },
    });

    const email = lastEmailTo('new@example.com');
    expect(email?.subject).toBe('Join Acme Studio on Workhuddle');
    expect(email?.text).toContain('Olive Owner');
    const stored = await prisma.invitation.findFirstOrThrow({ where: { organizationId: org.id } });
    expect(stored.tokenHash).toBe(hashToken(tokenFrom(email)));
    expect(stored.expiresAt.getTime() - Date.now()).toBeGreaterThan(6.9 * DAY);
    expect(await activityActions(org.id)).toContain('member.invited');
  });

  it('only lets the owner invite admins, and nobody invite an owner', async () => {
    const { owner, org } = await setup();
    const admin = await addMember(owner, org.id, 'admin@example.com', 'admin');
    const asAdmin = await admin.client.post(invPath(org.id), {
      email: 'x@example.com',
      role: 'admin',
    });
    expect(asAdmin.status).toBe(403);
    expect(asAdmin.body.code).toBe('ROLE_NOT_ASSIGNABLE');
    expect(
      (await owner.post(invPath(org.id), { email: 'x@example.com', role: 'owner' })).status,
    ).toBe(422);
    expect(
      (await owner.post(invPath(org.id), { email: 'x@example.com', role: 'admin' })).status,
    ).toBe(201);
  });

  it('refuses people who are already members', async () => {
    const { owner, org } = await setup();
    const res = await owner.post(invPath(org.id), { email: 'owner@example.com', role: 'viewer' });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('ALREADY_MEMBER');
  });

  it('is limited to people who can manage members', async () => {
    const { owner, org } = await setup();
    for (const role of ['manager', 'team_lead', 'employee', 'viewer']) {
      const m = await addMember(owner, org.id, `${role}@example.com`, role);
      expect(
        (await m.client.post(invPath(org.id), { email: 'x@example.com', role: 'viewer' })).status,
      ).toBe(403);
      expect((await m.client.get(invPath(org.id))).status).toBe(403);
    }
  });

  it('replaces the old link when the same address is invited again', async () => {
    const { owner, org } = await setup();
    await owner.post(invPath(org.id), { email: 'new@example.com', role: 'viewer' }).expect(201);
    const first = tokenFrom(lastEmailTo('new@example.com'));
    await owner.post(invPath(org.id), { email: 'new@example.com', role: 'employee' }).expect(201);
    const second = tokenFrom(lastEmailTo('new@example.com'));

    const invitee = await signedInClient('new@example.com', 'Nina New');
    expect((await invitee.post('/invitations/accept', { token: first })).status).toBe(400);
    const accepted = await invitee.post('/invitations/accept', { token: second });
    expect(accepted.status).toBe(200);
    expect(accepted.body.data.organization.role).toBe('employee');
  });
});

describe('list, resend, revoke', () => {
  it('lists open invitations with a pending or expired status', async () => {
    const { owner, org } = await setup();
    await owner.post(invPath(org.id), { email: 'a@example.com', role: 'viewer' });
    await owner.post(invPath(org.id), { email: 'b@example.com', role: 'viewer' });
    await prisma.invitation.updateMany({
      where: { email: 'b@example.com' },
      data: { expiresAt: new Date(Date.now() - DAY) },
    });
    const list = (await owner.get(invPath(org.id)).expect(200)).body.data;
    expect(list.total).toBe(2);
    const status = Object.fromEntries(
      list.items.map((i: { email: string; status: string }) => [i.email, i.status]),
    );
    expect(status).toEqual({ 'a@example.com': 'pending', 'b@example.com': 'expired' });
  });

  it('resends with a new link and expiry, and the old link dies', async () => {
    const { owner, org } = await setup();
    const created = await owner.post(invPath(org.id), { email: 'a@example.com', role: 'viewer' });
    const id = created.body.data.invitation.id;
    const oldToken = tokenFrom(lastEmailTo('a@example.com'));
    await prisma.invitation.update({
      where: { id },
      data: { expiresAt: new Date(Date.now() - DAY) },
    });

    const res = await owner.post(invPath(org.id, `/${id}/resend`)).expect(200);
    expect(res.body.data.invitation.status).toBe('pending');
    const newToken = tokenFrom(lastEmailTo('a@example.com'));
    expect(newToken).not.toBe(oldToken);

    const invitee = await signedInClient('a@example.com', 'Ann A');
    expect((await invitee.post('/invitations/accept', { token: oldToken })).status).toBe(400);
    expect((await invitee.post('/invitations/accept', { token: newToken })).status).toBe(200);
    expect(await activityActions(org.id)).toEqual(
      expect.arrayContaining(['invitation.resent', 'invitation.accepted']),
    );
  });

  it('revokes, and a revoked link cannot be used', async () => {
    const { owner, org } = await setup();
    const created = await owner.post(invPath(org.id), { email: 'a@example.com', role: 'viewer' });
    const token = tokenFrom(lastEmailTo('a@example.com'));
    await owner.delete(invPath(org.id, `/${created.body.data.invitation.id}`)).expect(200);

    expect((await owner.get(invPath(org.id))).body.data.total).toBe(0);
    const invitee = await signedInClient('a@example.com', 'Ann A');
    expect((await invitee.post('/invitations/accept', { token })).status).toBe(400);
    expect((await client().post('/invitations/preview', { token })).status).toBe(400);
  });

  it('stops admins from managing invitations for admins', async () => {
    const { owner, org } = await setup();
    const admin = await addMember(owner, org.id, 'admin@example.com', 'admin');
    const created = await owner.post(invPath(org.id), { email: 'a@example.com', role: 'admin' });
    const id = created.body.data.invitation.id;
    expect((await admin.client.delete(invPath(org.id, `/${id}`))).status).toBe(403);
    expect((await admin.client.post(invPath(org.id, `/${id}/resend`))).status).toBe(403);
    await owner.delete(invPath(org.id, `/${id}`)).expect(200);
  });

  it('answers 404 for an unknown invitation', async () => {
    const { owner, org } = await setup();
    const res = await owner.delete(invPath(org.id, '/6f1c2a3e-0000-4000-8000-000000000000'));
    expect(res.status).toBe(404);
  });
});

describe('preview and accept', () => {
  it('previews without signing in, and reveals nothing for a bad token', async () => {
    const { owner, org } = await setup();
    await owner.post(invPath(org.id), { email: 'a@example.com', role: 'manager' });
    const token = tokenFrom(lastEmailTo('a@example.com'));
    const res = await client().post('/invitations/preview', { token }).expect(200);
    expect(res.body.data.invitation).toMatchObject({
      organizationName: 'Acme Studio',
      email: 'a@example.com',
      role: 'manager',
      inviterName: 'Olive Owner',
    });
    const bad = await client().post('/invitations/preview', { token: 'x'.repeat(43) });
    expect(bad.status).toBe(400);
    expect(bad.body.code).toBe('INVALID_TOKEN');
  });

  it('adds the member with the invited role and logs it', async () => {
    const { owner, org } = await setup();
    const m = await addMember(owner, org.id, 'a@example.com', 'team_lead');
    const member = await prisma.organizationMember.findUniqueOrThrow({
      where: { id: m.membershipId },
    });
    expect(member.role).toBe('team_lead');
    const open = await prisma.invitation.findFirstOrThrow({ where: { organizationId: org.id } });
    expect(open.acceptedAt).not.toBeNull();
    expect(open.acceptedById).toBe(m.userId);
    expect(await activityActions(org.id)).toContain('invitation.accepted');
  });

  it('needs a signed-in user', async () => {
    const { owner, org } = await setup();
    await owner.post(invPath(org.id), { email: 'a@example.com', role: 'viewer' });
    const token = tokenFrom(lastEmailTo('a@example.com'));
    expect((await client().post('/invitations/accept', { token })).status).toBe(401);
  });

  it('is bound to the invited email address', async () => {
    const { owner, org } = await setup();
    await owner.post(invPath(org.id), { email: 'a@example.com', role: 'viewer' });
    const token = tokenFrom(lastEmailTo('a@example.com'));
    const stranger = await signedInClient('stranger@example.com', 'Sam Stranger');
    const res = await stranger.post('/invitations/accept', { token });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('INVITATION_EMAIL_MISMATCH');
    expect(await prisma.organizationMember.count({ where: { organizationId: org.id } })).toBe(1);
    // The right person can still use it.
    const invitee = await signedInClient('a@example.com', 'Ann A');
    expect((await invitee.post('/invitations/accept', { token })).status).toBe(200);
  });

  it('works once', async () => {
    const { owner, org } = await setup();
    await owner.post(invPath(org.id), { email: 'a@example.com', role: 'viewer' });
    const token = tokenFrom(lastEmailTo('a@example.com'));
    const invitee = await signedInClient('a@example.com', 'Ann A');
    await invitee.post('/invitations/accept', { token }).expect(200);
    expect((await invitee.post('/invitations/accept', { token })).status).toBe(400);
  });

  it('lets only one of two simultaneous accepts through', async () => {
    const { owner, org } = await setup();
    await owner.post(invPath(org.id), { email: 'a@example.com', role: 'viewer' });
    const token = tokenFrom(lastEmailTo('a@example.com'));
    const invitee = await signedInClient('a@example.com', 'Ann A');
    const results = await Promise.all([
      invitee.post('/invitations/accept', { token }),
      invitee.post('/invitations/accept', { token }),
    ]);
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    expect(await prisma.organizationMember.count({ where: { organizationId: org.id } })).toBe(2);
  });

  it('refuses an expired invitation', async () => {
    const { owner, org } = await setup();
    await owner.post(invPath(org.id), { email: 'a@example.com', role: 'viewer' });
    const token = tokenFrom(lastEmailTo('a@example.com'));
    await prisma.invitation.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    const invitee = await signedInClient('a@example.com', 'Ann A');
    expect((await invitee.post('/invitations/accept', { token })).status).toBe(400);
    expect((await client().post('/invitations/preview', { token })).status).toBe(400);
  });

  it('lets someone join a second workspace', async () => {
    const { owner, org } = await setup();
    const grace = await signedInClient('grace@example.com', 'Grace Hopper');
    const other = await createOrg(grace, 'Other Co');
    await addMember(owner, org.id, 'grace@example.com', 'viewer', 'Grace Hopper', grace);
    const mine = (await grace.get('/organizations').expect(200)).body.data.organizations;
    expect(mine.map((o: { id: string }) => o.id).sort()).toEqual([org.id, other.id].sort());
  });
});
