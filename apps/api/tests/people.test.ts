import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { activityActions, addMember, createOrg, resetDatabase, resetKeepingUsers, signedInClient } from './helpers';

// The accounts of this file are made once and reused; every test still gets fresh workspaces.
beforeAll(resetDatabase);
beforeEach(resetKeepingUsers);

async function setup() {
  const owner = await signedInClient('owner@example.com', 'Olive Owner');
  const org = await createOrg(owner, 'Acme Studio', { timezone: 'Asia/Kolkata' });
  const admin = await addMember(owner, org.id, 'admin@example.com', 'admin', 'Adam Admin');
  const lead = await addMember(owner, org.id, 'lead@example.com', 'team_lead', 'Lena Lead');
  const manager = await addMember(owner, org.id, 'manager@example.com', 'manager', 'Mia Manager');
  const employee = await addMember(owner, org.id, 'emp@example.com', 'employee', 'Eli Employee');
  const employee2 = await addMember(owner, org.id, 'emp2@example.com', 'employee', 'Ema Employee');
  const viewer = await addMember(owner, org.id, 'viewer@example.com', 'viewer', 'Vera Viewer');
  const team = (
    await owner
      .post(`/organizations/${org.id}/teams`, { name: 'Alpha', leadMemberIds: [lead.membershipId] })
      .expect(201)
  ).body.data.team;
  await owner
    .post(`/organizations/${org.id}/teams/${team.id}/members`, { memberId: employee.membershipId })
    .expect(201);
  return { owner, org, admin, lead, manager, employee, employee2, viewer, team };
}

const people = (orgId: string, rest = '') => `/organizations/${orgId}/people${rest}`;

describe('profiles', () => {
  it('starts empty, and lets people edit their own designation and skills', async () => {
    const s = await setup();
    const empty = (
      await s.employee.client.get(people(s.org.id, `/${s.employee.membershipId}`)).expect(200)
    ).body.data.person;
    expect(empty).toMatchObject({ designation: null, skills: [], department: null });
    expect(empty.access.editProfile).toBe('own');

    const res = await s.employee.client
      .patch(people(s.org.id, `/${s.employee.membershipId}`), {
        designation: '  Frontend developer ',
        skills: ['React', 'react', ' TypeScript '],
      })
      .expect(200);
    expect(res.body.data.person.designation).toBe('Frontend developer');
    expect(res.body.data.person.skills).toEqual(['React', 'TypeScript']);
    expect(await activityActions(s.org.id)).toContain('profile.updated');
  });

  it('keeps department and reporting manager for owners and admins', async () => {
    const s = await setup();
    const dept = (await s.owner.post(`/organizations/${s.org.id}/departments`, { name: 'Eng' }))
      .body.data.department;
    const own = people(s.org.id, `/${s.employee.membershipId}`);

    const blocked = await s.employee.client.patch(own, { departmentId: dept.id });
    expect(blocked.status).toBe(403);
    expect(blocked.body.code).toBe('FIELD_NOT_ALLOWED');
    const blocked2 = await s.employee.client.patch(own, {
      reportingManagerId: s.manager.membershipId,
    });
    expect(blocked2.status).toBe(403);

    const ok = await s.admin.client
      .patch(own, { departmentId: dept.id, reportingManagerId: s.manager.membershipId })
      .expect(200);
    expect(ok.body.data.person).toMatchObject({
      department: { name: 'Eng' },
      reportingManager: { id: s.manager.membershipId, name: 'Mia Manager' },
    });
  });

  it('refuses edits to other people from everyone but owners and admins', async () => {
    const s = await setup();
    const target = people(s.org.id, `/${s.employee.membershipId}`);
    for (const who of [s.lead, s.manager, s.employee2, s.viewer]) {
      expect((await who.client.patch(target, { designation: 'Boss' })).status).toBe(403);
    }
    // Viewers are read-only even on their own profile.
    const own = people(s.org.id, `/${s.viewer.membershipId}`);
    expect((await s.viewer.client.patch(own, { designation: 'Observer' })).status).toBe(403);
    await s.admin.client.patch(target, { designation: 'Engineer' }).expect(200);
  });

  it('rejects a self-report, a loop and a manager from another workspace', async () => {
    const s = await setup();
    const emp = people(s.org.id, `/${s.employee.membershipId}`);
    const mgr = people(s.org.id, `/${s.manager.membershipId}`);

    const self = await s.admin.client.patch(emp, { reportingManagerId: s.employee.membershipId });
    expect(self.status).toBe(422);

    await s.admin.client.patch(emp, { reportingManagerId: s.manager.membershipId }).expect(200);
    const loop = await s.admin.client.patch(mgr, { reportingManagerId: s.employee.membershipId });
    expect(loop.status).toBe(422);
    expect(loop.body.code).toBe('REPORTING_CYCLE');

    const other = await signedInClient('other@example.com', 'Other Owner');
    const otherOrg = await createOrg(other, 'Other Co');
    const foreign = await prisma.organizationMember.findFirstOrThrow({
      where: { organizationId: otherOrg.id },
    });
    const res = await s.admin.client.patch(emp, { reportingManagerId: foreign.id });
    expect(res.status).toBe(422);
  });

  it('clears reports when their manager leaves the workspace', async () => {
    const s = await setup();
    const emp = people(s.org.id, `/${s.employee.membershipId}`);
    await s.admin.client.patch(emp, { reportingManagerId: s.manager.membershipId }).expect(200);
    await s.owner
      .delete(`/organizations/${s.org.id}/members/${s.manager.membershipId}`)
      .expect(200);
    const person = (await s.owner.get(emp).expect(200)).body.data.person;
    expect(person.reportingManager).toBeNull();
  });

  it('validates fields', async () => {
    const s = await setup();
    const own = people(s.org.id, `/${s.employee.membershipId}`);
    expect((await s.employee.client.patch(own, {})).status).toBe(422);
    expect((await s.employee.client.patch(own, { designation: 'x'.repeat(81) })).status).toBe(422);
    const many = Array.from({ length: 21 }, (_, i) => `skill${i}`);
    expect((await s.employee.client.patch(own, { skills: many })).status).toBe(422);
    expect((await s.employee.client.patch(own, { skills: ['ok', ''] })).status).toBe(422);
    const cleared = await s.employee.client.patch(own, { designation: '' }).expect(200);
    expect(cleared.body.data.person.designation).toBeNull();
  });
});

describe('directory', () => {
  it('searches, filters and hides emails from people who cannot manage members', async () => {
    const s = await setup();
    const dept = (await s.owner.post(`/organizations/${s.org.id}/departments`, { name: 'Eng' }))
      .body.data.department;
    await s.admin.client
      .patch(people(s.org.id, `/${s.employee.membershipId}`), {
        designation: 'Designer',
        skills: ['Figma'],
        departmentId: dept.id,
      })
      .expect(200);

    const byTeam = (await s.owner.get(`${people(s.org.id)}?teamId=${s.team.id}`).expect(200)).body
      .data;
    expect(byTeam.items.map((p: { name: string }) => p.name).sort()).toEqual([
      'Eli Employee',
      'Lena Lead',
    ]);
    const bySkill = (await s.owner.get(`${people(s.org.id)}?skill=figma`).expect(200)).body.data;
    expect(bySkill.items.map((p: { name: string }) => p.name)).toEqual(['Eli Employee']);
    const byDept = (await s.owner.get(`${people(s.org.id)}?departmentId=${dept.id}`).expect(200))
      .body.data;
    expect(byDept.total).toBe(1);
    const byTitle = (await s.owner.get(`${people(s.org.id)}?q=design`).expect(200)).body.data;
    expect(byTitle.total).toBe(1);

    const asEmployee = (await s.employee2.client.get(people(s.org.id)).expect(200)).body.data.items;
    expect(asEmployee.every((p: { email: unknown }) => p.email === null)).toBe(true);
    const secret = (
      await s.employee2.client.get(`${people(s.org.id)}?q=manager@example`).expect(200)
    ).body.data;
    expect(secret.total).toBe(0);
    expect(
      (await s.owner.get(`${people(s.org.id)}?q=manager@example`).expect(200)).body.data.total,
    ).toBe(1);
  });
});

describe('capacity', () => {
  const cap = (orgId: string, memberId: string, rest = '') =>
    people(orgId, `/${memberId}/capacity${rest}`);

  it('applies the latest entry that has started, in the workspace time zone', async () => {
    const s = await setup();
    const path = cap(s.org.id, s.employee.membershipId);
    await s.admin.client.put(path, { hoursPerWeek: 40, effectiveFrom: '2020-01-01' }).expect(200);
    await s.admin.client.put(path, { hoursPerWeek: 30, effectiveFrom: '2021-06-01' }).expect(200);
    const res = await s.admin.client
      .put(path, { hoursPerWeek: 20.5, effectiveFrom: '2999-01-01' })
      .expect(200);

    const c = res.body.data.capacity;
    expect(c.current).toMatchObject({ hoursPerWeek: 30, effectiveFrom: '2021-06-01' });
    expect(c.next).toMatchObject({ hoursPerWeek: 20.5, effectiveFrom: '2999-01-01' });
    expect(c.entries.map((e: { effectiveFrom: string }) => e.effectiveFrom)).toEqual([
      '2999-01-01',
      '2021-06-01',
      '2020-01-01',
    ]);

    // The same date replaces its entry instead of adding one.
    const replaced = await s.admin.client
      .put(path, { hoursPerWeek: 32, effectiveFrom: '2021-06-01' })
      .expect(200);
    expect(replaced.body.data.capacity.entries).toHaveLength(3);
    expect(replaced.body.data.capacity.current.hoursPerWeek).toBe(32);

    const id = replaced.body.data.capacity.entries[0].id;
    const removed = await s.admin.client.delete(`${path}/${id}`).expect(200);
    expect(removed.body.data.capacity.next).toBeNull();
    expect(await activityActions(s.org.id)).toEqual(
      expect.arrayContaining(['capacity.set', 'capacity.removed']),
    );
  });

  it('validates hours and dates', async () => {
    const s = await setup();
    const path = cap(s.org.id, s.employee.membershipId);
    for (const body of [
      { hoursPerWeek: -1, effectiveFrom: '2026-01-01' },
      { hoursPerWeek: 169, effectiveFrom: '2026-01-01' },
      { hoursPerWeek: 7.123, effectiveFrom: '2026-01-01' },
      { hoursPerWeek: '40', effectiveFrom: '2026-01-01' },
      { hoursPerWeek: 40, effectiveFrom: '2026-02-30' },
      { hoursPerWeek: 40, effectiveFrom: 'tomorrow' },
    ]) {
      expect((await s.admin.client.put(path, body)).status).toBe(422);
    }
    expect(
      (await s.admin.client.put(path, { hoursPerWeek: 0, effectiveFrom: '2026-01-01' })).status,
    ).toBe(200);
  });

  it('lets a team lead manage capacity for their own team only, and never their own', async () => {
    const s = await setup();
    const body = { hoursPerWeek: 36, effectiveFrom: '2026-01-05' };
    await s.lead.client.put(cap(s.org.id, s.employee.membershipId), body).expect(200);
    for (const target of [s.employee2, s.lead, s.manager]) {
      const res = await s.lead.client.put(cap(s.org.id, target.membershipId), body);
      expect(res.status).toBe(403);
    }
    // They can read their team's capacity, not the others'.
    await s.lead.client.get(cap(s.org.id, s.employee.membershipId)).expect(200);
    expect((await s.lead.client.get(cap(s.org.id, s.employee2.membershipId))).status).toBe(403);
  });

  it('shows capacity to the person, managers and admins, but not to peers or viewers', async () => {
    const s = await setup();
    await s.admin.client
      .put(cap(s.org.id, s.employee.membershipId), {
        hoursPerWeek: 40,
        effectiveFrom: '2026-01-05',
      })
      .expect(200);
    await s.employee.client.get(cap(s.org.id, s.employee.membershipId)).expect(200);
    await s.manager.client.get(cap(s.org.id, s.employee.membershipId)).expect(200);
    await s.owner.get(cap(s.org.id, s.employee.membershipId)).expect(200);
    expect((await s.employee2.client.get(cap(s.org.id, s.employee.membershipId))).status).toBe(403);
    expect((await s.viewer.client.get(cap(s.org.id, s.employee.membershipId))).status).toBe(403);

    // Seeing is not setting.
    const body = { hoursPerWeek: 10, effectiveFrom: '2026-02-01' };
    for (const who of [s.employee, s.manager, s.viewer]) {
      expect((await who.client.put(cap(s.org.id, s.employee.membershipId), body)).status).toBe(403);
    }
  });

  it('reports what the viewer may do on the person record', async () => {
    const s = await setup();
    const asLead = (
      await s.lead.client.get(people(s.org.id, `/${s.employee.membershipId}`)).expect(200)
    ).body.data.person.access;
    expect(asLead).toEqual({ editProfile: null, viewCapacity: true, manageCapacity: true });
    const asPeer = (
      await s.employee2.client.get(people(s.org.id, `/${s.employee.membershipId}`)).expect(200)
    ).body.data.person.access;
    expect(asPeer).toEqual({ editProfile: null, viewCapacity: false, manageCapacity: false });
  });
});
