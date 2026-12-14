import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import {
  activityActions,
  addMember,
  client,
  createOrg,
  resetDatabase,
  signedInClient,
} from './helpers';

beforeEach(resetDatabase);

describe('create workspace', () => {
  it('makes the creator the owner and writes the first log entry', async () => {
    const ada = await signedInClient();
    const org = await createOrg(ada, 'Acme Studio', { timezone: 'Asia/Kolkata' });

    expect(org).toMatchObject({
      name: 'Acme Studio',
      slug: 'acme-studio',
      timezone: 'Asia/Kolkata',
      role: 'owner',
    });
    const members = await prisma.organizationMember.findMany({ where: { organizationId: org.id } });
    expect(members).toHaveLength(1);
    expect(members[0]?.role).toBe('owner');
    expect(await activityActions(org.id)).toEqual(['organization.created']);
  });

  it('defaults the time zone to UTC and finds a free address when the name repeats', async () => {
    const ada = await signedInClient('ada@example.com');
    const grace = await signedInClient('grace@example.com', 'Grace Hopper');
    const first = await createOrg(ada, 'Acme');
    const second = await createOrg(grace, 'Acme');
    expect(first.timezone).toBe('UTC');
    expect(first.slug).toBe('acme');
    expect(second.slug).toBe('acme-2');
  });

  it('refuses an address that is already taken, with a field error', async () => {
    const ada = await signedInClient();
    await createOrg(ada, 'Acme', { slug: 'acme' });
    const res = await ada.post('/organizations', { name: 'Other', slug: 'acme' });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: 'SLUG_TAKEN', errors: { slug: expect.any(Array) } });
  });

  it('validates the input', async () => {
    const ada = await signedInClient();
    const res = await ada.post('/organizations', {
      name: 'A',
      slug: 'Bad Slug',
      timezone: '+05:30',
    });
    expect(res.status).toBe(422);
    expect(Object.keys(res.body.errors).sort()).toEqual(['name', 'slug', 'timezone']);
  });

  it('needs a signed-in user', async () => {
    const res = await client().post('/organizations', { name: 'Acme' });
    expect(res.status).toBe(401);
  });

  it('survives two creations racing for the same address', async () => {
    const ada = await signedInClient();
    const results = await Promise.all([
      ada.post('/organizations', { name: 'Race Co' }),
      ada.post('/organizations', { name: 'Race Co' }),
      ada.post('/organizations', { name: 'Race Co' }),
    ]);
    expect(results.map((r) => r.status)).toEqual([201, 201, 201]);
    const slugs = results.map((r) => r.body.data.organization.slug);
    expect(new Set(slugs).size).toBe(3);
  });
});

describe('list and switch', () => {
  it('lists only the workspaces the person belongs to, with their role in each', async () => {
    const ada = await signedInClient('ada@example.com');
    const grace = await signedInClient('grace@example.com', 'Grace Hopper');
    const acme = await createOrg(ada, 'Acme');
    const other = await createOrg(grace, 'Other');
    const { client: dev } = await addMember(ada, acme.id, 'dev@example.com', 'viewer');
    expect(other.id).not.toBe(acme.id);

    const mine = await ada.get('/organizations').expect(200);
    expect(mine.body.data.organizations.map((o: { id: string }) => o.id)).toEqual([acme.id]);

    const devOrgs = (await dev.get('/organizations').expect(200)).body.data.organizations;
    expect(devOrgs).toHaveLength(1);
    expect(devOrgs[0]).toMatchObject({ id: acme.id, role: 'viewer' });
    expect(devOrgs.some((o: { id: string }) => o.id === other.id)).toBe(false);
  });

  it('evaluates the role per workspace', async () => {
    const ada = await signedInClient('ada@example.com');
    const grace = await signedInClient('grace@example.com', 'Grace Hopper');
    const adas = await createOrg(ada, 'Ada Works');
    const graces = await createOrg(grace, 'Grace Works');
    await addMember(grace, graces.id, 'ada@example.com', 'viewer', 'Ada Lovelace', ada);

    await ada.patch(`/organizations/${adas.id}`, { name: 'Renamed' }).expect(200);
    const res = await ada.patch(`/organizations/${graces.id}`, { name: 'Nope' });
    expect(res.status).toBe(403);
  });
});

describe('settings', () => {
  it('lets the owner and admins change the name and time zone, and logs what changed', async () => {
    const owner = await signedInClient('owner@example.com', 'Olive Owner');
    const org = await createOrg(owner);
    const admin = await addMember(owner, org.id, 'admin@example.com', 'admin');

    const res = await owner
      .patch(`/organizations/${org.id}`, { name: 'Acme Labs', timezone: 'Asia/Kolkata' })
      .expect(200);
    expect(res.body.data.organization).toMatchObject({
      name: 'Acme Labs',
      timezone: 'Asia/Kolkata',
    });
    await admin.client.patch(`/organizations/${org.id}`, { timezone: 'UTC' }).expect(200);

    const logs = await prisma.activityLog.findMany({
      where: { organizationId: org.id, action: 'organization.updated' },
      orderBy: { createdAt: 'asc' },
    });
    expect(logs).toHaveLength(2);
    expect(logs[0]?.metadata).toMatchObject({
      name: { from: 'Acme Studio', to: 'Acme Labs' },
      timezone: { from: 'UTC', to: 'Asia/Kolkata' },
    });
  });

  it('does nothing and logs nothing when nothing changed', async () => {
    const owner = await signedInClient();
    const org = await createOrg(owner);
    await owner.patch(`/organizations/${org.id}`, { name: org.name }).expect(200);
    expect(await activityActions(org.id)).toEqual(['organization.created']);
  });

  it('refuses everyone else', async () => {
    const owner = await signedInClient('owner@example.com', 'Olive Owner');
    const org = await createOrg(owner);
    for (const role of ['manager', 'team_lead', 'employee', 'viewer']) {
      const m = await addMember(owner, org.id, `${role}@example.com`, role);
      const res = await m.client.patch(`/organizations/${org.id}`, { name: 'Hijacked' });
      expect(res.status, role).toBe(403);
    }
    const unchanged = await prisma.organization.findUniqueOrThrow({ where: { id: org.id } });
    expect(unchanged.name).toBe(org.name);
  });

  it('rejects an invalid time zone and an empty update', async () => {
    const owner = await signedInClient();
    const org = await createOrg(owner);
    expect((await owner.patch(`/organizations/${org.id}`, { timezone: 'Mars/Base' })).status).toBe(
      422,
    );
    expect((await owner.patch(`/organizations/${org.id}`, {})).status).toBe(422);
  });
});

describe('overview', () => {
  it('shows counts to everyone and invitations and activity only to those who may see them', async () => {
    const owner = await signedInClient('owner@example.com', 'Olive Owner');
    const org = await createOrg(owner);
    const employee = await addMember(owner, org.id, 'emp@example.com', 'employee');
    await owner.post(`/organizations/${org.id}/invitations`, {
      email: 'new@example.com',
      role: 'viewer',
    });

    const asOwner = (await owner.get(`/organizations/${org.id}/overview`).expect(200)).body.data
      .overview;
    expect(asOwner).toMatchObject({
      role: 'owner',
      memberCount: 2,
      roleCounts: { owner: 1, employee: 1 },
      pendingInvitations: 1,
    });
    expect(asOwner.recentActivity.length).toBeGreaterThan(0);

    const asEmployee = (await employee.client.get(`/organizations/${org.id}/overview`).expect(200))
      .body.data.overview;
    expect(asEmployee).toMatchObject({
      role: 'employee',
      memberCount: 2,
      pendingInvitations: null,
    });
    expect(asEmployee.recentActivity).toBeNull();
  });
});

describe('membership id', () => {
  it('gives each person their own membership id so they can leave', async () => {
    const owner = await signedInClient('owner@example.com', 'Olive Owner');
    const org = await createOrg(owner);
    const m = await addMember(owner, org.id, 'emp@example.com', 'employee');
    const mine = (await m.client.get('/organizations').expect(200)).body.data.organizations[0];
    expect(mine.memberId).toBe(m.membershipId);
    await m.client.delete(`/organizations/${org.id}/members/${mine.memberId}`).expect(200);
  });
});
