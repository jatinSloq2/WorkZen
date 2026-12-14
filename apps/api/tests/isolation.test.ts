import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { addMember, client, createOrg, resetDatabase, signedInClient } from './helpers';

/**
 * Phase 2 "done when": one organization cannot read or change another's data.
 * Two separate workspaces, each with its own owner and members. Every organization-scoped
 * route is called by the other tenant's people and must answer 404, never leak, never change.
 */
beforeEach(resetDatabase);

const A_ID = '6f1c2a3e-0000-4000-8000-000000000001';

async function twoTenants() {
  const aliceOwner = await signedInClient('alice@a.example', 'Alice A');
  const orgA = await createOrg(aliceOwner, 'Tenant A');
  const aliceAdmin = await addMember(aliceOwner, orgA.id, 'admin@a.example', 'admin');
  const aEmployee = await addMember(aliceOwner, orgA.id, 'emp@a.example', 'employee');
  await aliceOwner.post(`/organizations/${orgA.id}/invitations`, {
    email: 'pending@a.example',
    role: 'viewer',
  });
  const aInvitation = await prisma.invitation.findFirstOrThrow({
    where: { organizationId: orgA.id, email: 'pending@a.example' },
  });

  const bobOwner = await signedInClient('bob@b.example', 'Bob B');
  const orgB = await createOrg(bobOwner, 'Tenant B');
  const bAdmin = await addMember(bobOwner, orgB.id, 'admin@b.example', 'admin');
  const bEmployee = await addMember(bobOwner, orgB.id, 'emp@b.example', 'employee');
  await bobOwner.post(`/organizations/${orgB.id}/invitations`, {
    email: 'pending@b.example',
    role: 'viewer',
  });
  const bInvitation = await prisma.invitation.findFirstOrThrow({
    where: { organizationId: orgB.id, email: 'pending@b.example' },
  });

  return {
    a: {
      owner: aliceOwner,
      admin: aliceAdmin.client,
      employee: aEmployee,
      org: orgA,
      invitation: aInvitation,
    },
    b: {
      owner: bobOwner,
      admin: bAdmin.client,
      employee: bEmployee,
      org: orgB,
      invitation: bInvitation,
    },
  };
}

describe('every organization route answers 404 to another tenant', () => {
  it.each([['owner'], ['admin']] as const)("including B's %s calling A's routes", async (who) => {
    const { a, b } = await twoTenants();
    const caller = who === 'owner' ? b.owner : b.admin;
    const o = a.org.id;
    const calls = [
      () => caller.get(`/organizations/${o}`),
      () => caller.patch(`/organizations/${o}`, { name: 'Hijacked' }),
      () => caller.get(`/organizations/${o}/overview`),
      () => caller.get(`/organizations/${o}/members`),
      () =>
        caller.patch(`/organizations/${o}/members/${a.employee.membershipId}`, { role: 'viewer' }),
      () => caller.delete(`/organizations/${o}/members/${a.employee.membershipId}`),
      () =>
        caller.post(`/organizations/${o}/members/${a.employee.membershipId}/transfer-ownership`),
      () => caller.get(`/organizations/${o}/invitations`),
      () =>
        caller.post(`/organizations/${o}/invitations`, { email: 'x@example.com', role: 'viewer' }),
      () => caller.post(`/organizations/${o}/invitations/${a.invitation.id}/resend`),
      () => caller.delete(`/organizations/${o}/invitations/${a.invitation.id}`),
      () => caller.get(`/organizations/${o}/activity`),
    ];
    for (const call of calls) {
      const res = await call();
      expect(res.status, `${res.request.method} ${res.request.url}`).toBe(404);
      expect(res.body.code).toBe('ORGANIZATION_NOT_FOUND');
    }

    // And nothing changed.
    const orgA = await prisma.organization.findUniqueOrThrow({ where: { id: o } });
    expect(orgA.name).toBe('Tenant A');
    expect(await prisma.organizationMember.count({ where: { organizationId: o } })).toBe(3);
    const owner = await prisma.organizationMember.findFirstOrThrow({
      where: { organizationId: o, role: 'owner' },
    });
    expect(owner.role).toBe('owner');
    const inv = await prisma.invitation.findUniqueOrThrow({ where: { id: a.invitation.id } });
    expect(inv.revokedAt).toBeNull();
    // Two accepted (admin, employee) and the one pending: nothing added, nothing removed.
    expect(await prisma.invitation.count({ where: { organizationId: o } })).toBe(3);
  });

  it("does not let B's ids work inside B's own path against A's records", async () => {
    const { a, b } = await twoTenants();
    // Bob is a real member of B and uses B's path, but names A's records.
    const base = `/organizations/${b.org.id}`;
    expect(
      (await b.owner.patch(`${base}/members/${a.employee.membershipId}`, { role: 'viewer' }))
        .status,
    ).toBe(404);
    expect((await b.owner.delete(`${base}/members/${a.employee.membershipId}`)).status).toBe(404);
    expect(
      (await b.owner.post(`${base}/members/${a.employee.membershipId}/transfer-ownership`)).status,
    ).toBe(404);
    expect((await b.owner.delete(`${base}/invitations/${a.invitation.id}`)).status).toBe(404);
    expect((await b.owner.post(`${base}/invitations/${a.invitation.id}/resend`)).status).toBe(404);

    const member = await prisma.organizationMember.findUniqueOrThrow({
      where: { id: a.employee.membershipId },
    });
    expect(member.role).toBe('employee');
    expect(member.organizationId).toBe(a.org.id);
    const owner = await prisma.organizationMember.findFirstOrThrow({
      where: { organizationId: b.org.id, role: 'owner' },
    });
    expect(owner.role).toBe('owner');
  });

  it('keeps lists free of the other tenant', async () => {
    const { a, b } = await twoTenants();
    const members = (await a.owner.get(`/organizations/${a.org.id}/members`).expect(200)).body.data
      .items;
    expect(members.map((m: { userId: string }) => m.userId)).not.toContain(b.employee.userId);
    expect(members).toHaveLength(3);

    const invitations = (await a.owner.get(`/organizations/${a.org.id}/invitations`).expect(200))
      .body.data;
    expect(invitations.items.map((i: { email: string }) => i.email)).toEqual(['pending@a.example']);

    const activity = (await a.owner.get(`/organizations/${a.org.id}/activity`).expect(200)).body
      .data.items;
    const text = JSON.stringify(activity);
    expect(text).not.toContain('b.example');
    expect(text).not.toContain('Tenant B');

    const orgs = (await a.owner.get('/organizations').expect(200)).body.data.organizations;
    expect(orgs.map((o: { id: string }) => o.id)).toEqual([a.org.id]);
  });

  it('treats unknown and malformed ids the same as another tenant', async () => {
    const { a } = await twoTenants();
    for (const id of [A_ID, 'not-a-uuid', '1']) {
      const res = await a.owner.get(`/organizations/${id}`);
      expect(res.status).toBe(404);
      expect(res.body.code).toBe('ORGANIZATION_NOT_FOUND');
    }
  });

  it('refuses people who are signed out', async () => {
    const { a } = await twoTenants();
    const anon = client();
    expect((await anon.get(`/organizations/${a.org.id}`)).status).toBe(401);
    expect((await anon.get(`/organizations/${a.org.id}/members`)).status).toBe(401);
    expect((await anon.patch(`/organizations/${a.org.id}`, { name: 'x1' })).status).toBe(401);
    expect((await anon.get('/organizations')).status).toBe(401);
  });

  it('cuts access at once when a member leaves, so a stale id gives nothing', async () => {
    const { a } = await twoTenants();
    await a.employee.client
      .delete(`/organizations/${a.org.id}/members/${a.employee.membershipId}`)
      .expect(200);
    expect((await a.employee.client.get(`/organizations/${a.org.id}/overview`)).status).toBe(404);
  });
});

describe('the activity log', () => {
  it('records who did what, newest first, and only owners and admins can read it', async () => {
    const { a } = await twoTenants();
    await a.owner.patch(`/organizations/${a.org.id}`, { name: 'Tenant A Renamed' }).expect(200);

    const res = (await a.admin.get(`/organizations/${a.org.id}/activity`).expect(200)).body.data;
    expect(res.items[0]).toMatchObject({
      action: 'organization.updated',
      actor: { name: 'Alice A' },
      metadata: { name: { from: 'Tenant A', to: 'Tenant A Renamed' } },
    });
    expect(res.items.at(-1).action).toBe('organization.created');

    const filtered = (
      await a.owner.get(`/organizations/${a.org.id}/activity?action=member.invited`).expect(200)
    ).body.data;
    expect(filtered.items.every((i: { action: string }) => i.action === 'member.invited')).toBe(
      true,
    );
    expect(filtered.total).toBeGreaterThan(0);

    expect((await a.employee.client.get(`/organizations/${a.org.id}/activity`)).status).toBe(403);
  });

  it('keeps an entry, without its actor, after that person is deleted', async () => {
    const { a } = await twoTenants();
    await prisma.user.delete({ where: { email: 'admin@a.example' } });
    const rows = await prisma.activityLog.findMany({
      where: { organizationId: a.org.id, actorId: null },
    });
    expect(rows.length).toBeGreaterThan(0);
    expect(await prisma.organizationMember.count({ where: { organizationId: a.org.id } })).toBe(2);
  });
});
