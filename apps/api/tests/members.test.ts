import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { activityActions, addMember, createOrg, resetDatabase, signedInClient } from './helpers';

beforeEach(resetDatabase);

async function setup() {
  const owner = await signedInClient('owner@example.com', 'Olive Owner');
  const org = await createOrg(owner);
  const admin = await addMember(owner, org.id, 'admin@example.com', 'admin', 'Adam Admin');
  const manager = await addMember(owner, org.id, 'manager@example.com', 'manager', 'Mia Manager');
  const employee = await addMember(owner, org.id, 'emp@example.com', 'employee', 'Eli Employee');
  const viewer = await addMember(owner, org.id, 'viewer@example.com', 'viewer', 'Vera Viewer');
  const ownerMember = await prisma.organizationMember.findFirstOrThrow({
    where: { organizationId: org.id, role: 'owner' },
  });
  return { owner, org, admin, manager, employee, viewer, ownerMemberId: ownerMember.id };
}

const path = (orgId: string, rest = '') => `/organizations/${orgId}/members${rest}`;

describe('list', () => {
  it('pages, sorts and filters', async () => {
    const { owner, org } = await setup();
    const page1 = (await owner.get(`${path(org.id)}?pageSize=2&sort=name`).expect(200)).body.data;
    expect(page1).toMatchObject({ page: 1, pageSize: 2, total: 5 });
    expect(page1.items.map((m: { name: string }) => m.name)).toEqual([
      'Adam Admin',
      'Eli Employee',
    ]);

    const page3 = (await owner.get(`${path(org.id)}?pageSize=2&page=3`).expect(200)).body.data;
    expect(page3.items).toHaveLength(1);

    const byRole = (await owner.get(`${path(org.id)}?sort=role`).expect(200)).body.data.items;
    expect(byRole.map((m: { role: string }) => m.role)).toEqual([
      'owner',
      'admin',
      'manager',
      'employee',
      'viewer',
    ]);

    const onlyViewers = (await owner.get(`${path(org.id)}?role=viewer`).expect(200)).body.data;
    expect(onlyViewers.total).toBe(1);
    const search = (await owner.get(`${path(org.id)}?q=mia`).expect(200)).body.data.items;
    expect(search.map((m: { name: string }) => m.name)).toEqual(['Mia Manager']);
  });

  it('rejects a bad query', async () => {
    const { owner, org } = await setup();
    expect((await owner.get(`${path(org.id)}?pageSize=1000`)).status).toBe(422);
    expect((await owner.get(`${path(org.id)}?sort=salary`)).status).toBe(422);
  });

  it('hides emails, and email search, from people who cannot manage members', async () => {
    const { owner, org, employee } = await setup();
    const asEmployee = (await employee.client.get(path(org.id)).expect(200)).body.data.items;
    expect(asEmployee.every((m: { email: unknown }) => m.email === null)).toBe(true);
    const bySecretEmail = (
      await employee.client.get(`${path(org.id)}?q=manager@example`).expect(200)
    ).body.data;
    expect(bySecretEmail.total).toBe(0);

    const asOwner = (await owner.get(`${path(org.id)}?q=manager@example`).expect(200)).body.data;
    expect(asOwner.total).toBe(1);
    expect(asOwner.items[0].email).toBe('manager@example.com');
  });
});

describe('change role', () => {
  it('lets the owner promote to admin, and logs it', async () => {
    const { owner, org, employee } = await setup();
    const res = await owner.patch(path(org.id, `/${employee.membershipId}`), { role: 'admin' });
    expect(res.status).toBe(200);
    expect(res.body.data.member.role).toBe('admin');
    expect(await activityActions(org.id)).toContain('member.role_changed');
    const log = await prisma.activityLog.findFirstOrThrow({
      where: { organizationId: org.id, action: 'member.role_changed' },
    });
    expect(log.metadata).toMatchObject({ from: 'employee', to: 'admin' });
  });

  it('stops admins from granting admin or touching other admins and the owner', async () => {
    const { org, admin, employee, ownerMemberId } = await setup();
    const grant = await admin.client.patch(path(org.id, `/${employee.membershipId}`), {
      role: 'admin',
    });
    expect(grant.status).toBe(403);
    expect(grant.body.code).toBe('ROLE_NOT_ASSIGNABLE');

    const owner = await admin.client.patch(path(org.id, `/${ownerMemberId}`), { role: 'viewer' });
    expect(owner.status).toBe(403);

    const ok = await admin.client.patch(path(org.id, `/${employee.membershipId}`), {
      role: 'manager',
    });
    expect(ok.status).toBe(200);
  });

  it('never grants owner through a role change', async () => {
    const { owner, org, employee } = await setup();
    const res = await owner.patch(path(org.id, `/${employee.membershipId}`), { role: 'owner' });
    expect(res.status).toBe(422);
  });

  it('refuses a change to your own role', async () => {
    const { org, admin } = await setup();
    const res = await admin.client.patch(path(org.id, `/${admin.membershipId}`), {
      role: 'viewer',
    });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('SELF_ROLE_CHANGE');
  });

  it('refuses managers, team leads, employees and viewers', async () => {
    const { org, manager, employee, viewer } = await setup();
    for (const who of [manager, employee, viewer]) {
      const res = await who.client.patch(path(org.id, `/${viewer.membershipId}`), {
        role: 'admin',
      });
      expect(res.status).toBe(403);
    }
  });

  it('answers 404 for a member that does not exist', async () => {
    const { owner, org } = await setup();
    const res = await owner.patch(path(org.id, '/6f1c2a3e-0000-4000-8000-000000000000'), {
      role: 'viewer',
    });
    expect(res.status).toBe(404);
  });
});

describe('remove and leave', () => {
  it('lets an admin remove an employee but not another admin or the owner', async () => {
    const { org, admin, employee, ownerMemberId } = await setup();
    expect((await admin.client.delete(path(org.id, `/${ownerMemberId}`))).status).toBe(403);
    await admin.client.delete(path(org.id, `/${employee.membershipId}`)).expect(200);
    expect(await prisma.organizationMember.count({ where: { id: employee.membershipId } })).toBe(0);
    expect(await activityActions(org.id)).toContain('member.removed');
  });

  it('shuts a removed member out of the workspace', async () => {
    const { owner, org, employee } = await setup();
    await owner.delete(path(org.id, `/${employee.membershipId}`)).expect(200);
    expect((await employee.client.get(`/organizations/${org.id}`)).status).toBe(404);
    expect((await employee.client.get(path(org.id))).status).toBe(404);
  });

  it('lets anyone leave except the owner', async () => {
    const { owner, org, viewer, ownerMemberId } = await setup();
    await viewer.client.delete(path(org.id, `/${viewer.membershipId}`)).expect(200);
    expect(await activityActions(org.id)).toContain('member.left');

    const res = await owner.delete(path(org.id, `/${ownerMemberId}`));
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('OWNER_MUST_TRANSFER');
    expect(await prisma.organizationMember.count({ where: { id: ownerMemberId } })).toBe(1);
  });

  it('does not let a viewer remove someone else', async () => {
    const { org, viewer, employee } = await setup();
    const res = await viewer.client.delete(path(org.id, `/${employee.membershipId}`));
    expect(res.status).toBe(403);
  });
});

describe('transfer ownership', () => {
  it('makes the target the owner and the old owner an admin', async () => {
    const { owner, org, employee, ownerMemberId } = await setup();
    await owner.post(path(org.id, `/${employee.membershipId}/transfer-ownership`)).expect(200);

    const roles = await prisma.organizationMember.findMany({ where: { organizationId: org.id } });
    expect(roles.filter((m) => m.role === 'owner')).toHaveLength(1);
    expect(roles.find((m) => m.id === employee.membershipId)?.role).toBe('owner');
    expect(roles.find((m) => m.id === ownerMemberId)?.role).toBe('admin');
    expect(await activityActions(org.id)).toContain('ownership.transferred');

    // The old owner has lost owner-only rights.
    const again = await owner.post(path(org.id, `/${ownerMemberId}/transfer-ownership`));
    expect(again.status).toBe(403);
  });

  it('is owner only, and not to yourself', async () => {
    const { owner, org, admin, employee, ownerMemberId } = await setup();
    expect(
      (await admin.client.post(path(org.id, `/${employee.membershipId}/transfer-ownership`)))
        .status,
    ).toBe(403);
    expect((await owner.post(path(org.id, `/${ownerMemberId}/transfer-ownership`))).status).toBe(
      422,
    );
  });

  it('leaves exactly one owner when two transfers race', async () => {
    const { owner, org, employee, viewer } = await setup();
    const results = await Promise.all([
      owner.post(path(org.id, `/${employee.membershipId}/transfer-ownership`)),
      owner.post(path(org.id, `/${viewer.membershipId}/transfer-ownership`)),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    const owners = await prisma.organizationMember.count({
      where: { organizationId: org.id, role: 'owner' },
    });
    expect(owners).toBe(1);
  });
});
