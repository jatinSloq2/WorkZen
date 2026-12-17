import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { activityActions, addMember, createOrg, resetDatabase, resetKeepingUsers, signedInClient } from './helpers';

// The accounts of this file are made once and reused; every test still gets fresh workspaces.
beforeAll(resetDatabase);
beforeEach(resetKeepingUsers);

async function setup() {
  const owner = await signedInClient('owner@example.com', 'Olive Owner');
  const org = await createOrg(owner);
  const admin = await addMember(owner, org.id, 'admin@example.com', 'admin', 'Adam Admin');
  const lead = await addMember(owner, org.id, 'lead@example.com', 'team_lead', 'Lena Lead');
  const lead2 = await addMember(owner, org.id, 'lead2@example.com', 'team_lead', 'Liam Lead');
  const manager = await addMember(owner, org.id, 'manager@example.com', 'manager', 'Mia Manager');
  const employee = await addMember(owner, org.id, 'emp@example.com', 'employee', 'Eli Employee');
  const employee2 = await addMember(owner, org.id, 'emp2@example.com', 'employee', 'Ema Employee');
  const viewer = await addMember(owner, org.id, 'viewer@example.com', 'viewer', 'Vera Viewer');
  return { owner, org, admin, lead, lead2, manager, employee, employee2, viewer };
}

const teams = (orgId: string, rest = '') => `/organizations/${orgId}/teams${rest}`;

async function makeTeam(s: Awaited<ReturnType<typeof setup>>, name: string, leads: string[] = []) {
  const res = await s.owner.post(teams(s.org.id), { name, leadMemberIds: leads }).expect(201);
  return res.body.data.team as { id: string; name: string; leads: { memberId: string }[] };
}

describe('creating teams', () => {
  it('lets owners and admins create a team with leads, and logs it', async () => {
    const s = await setup();
    const dept = (
      await s.owner
        .post(`/organizations/${s.org.id}/departments`, { name: 'Engineering' })
        .expect(201)
    ).body.data.department;
    const res = await s.admin.client
      .post(teams(s.org.id), {
        name: 'Platform',
        description: 'Keeps the lights on',
        departmentId: dept.id,
        leadMemberIds: [s.lead.membershipId],
      })
      .expect(201);
    const team = res.body.data.team;
    expect(team).toMatchObject({
      name: 'Platform',
      memberCount: 1,
      department: { id: dept.id, name: 'Engineering' },
      canManage: true,
      canAdminister: true,
    });
    expect(team.leads).toEqual([{ memberId: s.lead.membershipId, name: 'Lena Lead' }]);
    expect(await activityActions(s.org.id)).toContain('team.created');
  });

  it('refuses everyone else, including team leads', async () => {
    const s = await setup();
    for (const who of [s.lead, s.manager, s.employee, s.viewer]) {
      const res = await who.client.post(teams(s.org.id), { name: 'Nope' });
      expect(res.status).toBe(403);
    }
    expect(await prisma.team.count()).toBe(0);
  });

  it('rejects a duplicate name, a bad lead and a foreign department', async () => {
    const s = await setup();
    await makeTeam(s, 'Platform');
    const dup = await s.owner.post(teams(s.org.id), { name: 'platform' });
    expect(dup.status).toBe(409);
    expect(dup.body.errors.name).toBeDefined();

    const notLead = await s.owner.post(teams(s.org.id), {
      name: 'Design',
      leadMemberIds: [s.employee.membershipId],
    });
    expect(notLead.status).toBe(422);
    expect(notLead.body.code).toBe('LEAD_NOT_ELIGIBLE');

    const other = await signedInClient('other@example.com', 'Other Owner');
    const otherOrg = await createOrg(other, 'Other Co');
    const foreignDept = (
      await other.post(`/organizations/${otherOrg.id}/departments`, { name: 'Sales' }).expect(201)
    ).body.data.department;
    const foreign = await s.owner.post(teams(s.org.id), {
      name: 'Design',
      departmentId: foreignDept.id,
    });
    expect(foreign.status).toBe(422);
    expect(foreign.body.errors.departmentId).toBeDefined();
    expect(await prisma.team.count({ where: { organizationId: s.org.id } })).toBe(1);
  });
});

describe('team membership', () => {
  it('lets one person belong to several teams', async () => {
    const s = await setup();
    const a = await makeTeam(s, 'Alpha');
    const b = await makeTeam(s, 'Beta');
    await s.owner
      .post(teams(s.org.id, `/${a.id}/members`), { memberId: s.employee.membershipId })
      .expect(201);
    await s.owner
      .post(teams(s.org.id, `/${b.id}/members`), { memberId: s.employee.membershipId })
      .expect(201);

    const person = (
      await s.owner.get(`/organizations/${s.org.id}/people/${s.employee.membershipId}`).expect(200)
    ).body.data.person;
    expect(person.teams.map((t: { name: string }) => t.name)).toEqual(['Alpha', 'Beta']);

    const again = await s.owner.post(teams(s.org.id, `/${a.id}/members`), {
      memberId: s.employee.membershipId,
    });
    expect(again.status).toBe(409);
    expect(again.body.code).toBe('ALREADY_IN_TEAM');
  });

  it('keeps a team lead inside the teams they lead', async () => {
    const s = await setup();
    const mine = await makeTeam(s, 'Mine', [s.lead.membershipId]);
    const other = await makeTeam(s, 'Other', [s.lead2.membershipId]);

    // May add and remove ordinary members of their own team, and edit its description.
    await s.lead.client
      .post(teams(s.org.id, `/${mine.id}/members`), { memberId: s.employee.membershipId })
      .expect(201);
    await s.lead.client
      .patch(teams(s.org.id, `/${mine.id}`), { description: 'We build things' })
      .expect(200);

    // May not touch another team.
    const intoOther = await s.lead.client.post(teams(s.org.id, `/${other.id}/members`), {
      memberId: s.employee2.membershipId,
    });
    expect(intoOther.status).toBe(403);
    expect(
      (await s.lead.client.patch(teams(s.org.id, `/${other.id}`), { description: 'Mine now' }))
        .status,
    ).toBe(403);

    // May not rename, appoint leads, remove leads or delete.
    const rename = await s.lead.client.patch(teams(s.org.id, `/${mine.id}`), { name: 'Renamed' });
    expect(rename.status).toBe(403);
    expect(rename.body.code).toBe('TEAM_LEAD_LIMIT');
    const appoint = await s.lead.client.post(teams(s.org.id, `/${mine.id}/members`), {
      memberId: s.employee2.membershipId,
      role: 'lead',
    });
    expect(appoint.status).toBe(403);
    expect(
      (await s.lead.client.delete(teams(s.org.id, `/${mine.id}/members/${s.lead.membershipId}`)))
        .status,
    ).toBe(403);
    expect((await s.lead.client.delete(teams(s.org.id, `/${mine.id}`))).status).toBe(403);

    // Removing an ordinary member works.
    await s.lead.client
      .delete(teams(s.org.id, `/${mine.id}/members/${s.employee.membershipId}`))
      .expect(200);

    const detail = (await s.lead.client.get(teams(s.org.id, `/${other.id}`)).expect(200)).body.data
      .team;
    expect(detail.canManage).toBe(false);
  });

  it('refuses employees, managers and viewers, but lets them read', async () => {
    const s = await setup();
    const t = await makeTeam(s, 'Alpha', [s.lead.membershipId]);
    for (const who of [s.employee, s.manager, s.viewer]) {
      expect(
        (
          await who.client.post(teams(s.org.id, `/${t.id}/members`), {
            memberId: s.employee2.membershipId,
          })
        ).status,
      ).toBe(403);
      expect(
        (await who.client.patch(teams(s.org.id, `/${t.id}`), { description: 'x' })).status,
      ).toBe(403);
      expect((await who.client.get(teams(s.org.id, `/${t.id}`))).status).toBe(200);
      expect((await who.client.get(teams(s.org.id))).status).toBe(200);
    }
  });

  it('only lets admins appoint leads, and only people who can lead', async () => {
    const s = await setup();
    const t = await makeTeam(s, 'Alpha');
    await s.owner
      .post(teams(s.org.id, `/${t.id}/members`), { memberId: s.employee.membershipId })
      .expect(201);
    const bad = await s.owner.patch(
      teams(s.org.id, `/${t.id}/members/${s.employee.membershipId}`),
      {
        role: 'lead',
      },
    );
    expect(bad.status).toBe(422);
    expect(bad.body.code).toBe('LEAD_NOT_ELIGIBLE');

    await s.owner
      .post(teams(s.org.id, `/${t.id}/members`), { memberId: s.lead.membershipId })
      .expect(201);
    const ok = await s.admin.client
      .patch(teams(s.org.id, `/${t.id}/members/${s.lead.membershipId}`), { role: 'lead' })
      .expect(200);
    expect(ok.body.data.team.leads).toHaveLength(1);
  });

  it('ends a team lead’s authority when their role changes', async () => {
    const s = await setup();
    const t = await makeTeam(s, 'Alpha', [s.lead.membershipId]);
    await s.owner
      .patch(`/organizations/${s.org.id}/members/${s.lead.membershipId}`, { role: 'employee' })
      .expect(200);

    const row = await prisma.teamMember.findFirstOrThrow({
      where: { teamId: t.id, memberId: s.lead.membershipId },
    });
    expect(row.role).toBe('member');
    const res = await s.lead.client.post(teams(s.org.id, `/${t.id}/members`), {
      memberId: s.employee2.membershipId,
    });
    expect(res.status).toBe(403);
  });

  it('drops team membership when someone leaves the workspace', async () => {
    const s = await setup();
    const t = await makeTeam(s, 'Alpha');
    await s.owner
      .post(teams(s.org.id, `/${t.id}/members`), { memberId: s.employee.membershipId })
      .expect(201);
    await s.owner
      .delete(`/organizations/${s.org.id}/members/${s.employee.membershipId}`)
      .expect(200);
    expect(await prisma.teamMember.count({ where: { teamId: t.id } })).toBe(0);
  });
});

describe('editing and deleting', () => {
  it('lets an admin rename, move and delete a team', async () => {
    const s = await setup();
    const t = await makeTeam(s, 'Alpha');
    const dept = (await s.owner.post(`/organizations/${s.org.id}/departments`, { name: 'Ops' }))
      .body.data.department;
    const res = await s.admin.client
      .patch(teams(s.org.id, `/${t.id}`), { name: 'Alpha Prime', departmentId: dept.id })
      .expect(200);
    expect(res.body.data.team).toMatchObject({ name: 'Alpha Prime', department: { name: 'Ops' } });

    await s.admin.client.delete(teams(s.org.id, `/${t.id}`)).expect(200);
    expect((await s.owner.get(teams(s.org.id, `/${t.id}`))).status).toBe(404);
    const actions = await activityActions(s.org.id);
    expect(actions).toEqual(expect.arrayContaining(['team.updated', 'team.deleted']));
  });

  it('keeps teams and people when their department is deleted', async () => {
    const s = await setup();
    const dept = (await s.owner.post(`/organizations/${s.org.id}/departments`, { name: 'Ops' }))
      .body.data.department;
    const t = (
      await s.owner.post(teams(s.org.id), { name: 'Alpha', departmentId: dept.id }).expect(201)
    ).body.data.team;
    await s.owner
      .patch(`/organizations/${s.org.id}/people/${s.employee.membershipId}`, {
        departmentId: dept.id,
      })
      .expect(200);

    await s.owner.delete(`/organizations/${s.org.id}/departments/${dept.id}`).expect(200);
    const after = (await s.owner.get(teams(s.org.id, `/${t.id}`)).expect(200)).body.data.team;
    expect(after.department).toBeNull();
    const person = (
      await s.owner.get(`/organizations/${s.org.id}/people/${s.employee.membershipId}`).expect(200)
    ).body.data.person;
    expect(person.department).toBeNull();
  });

  it('lists with search, department filter, "mine" and sorting', async () => {
    const s = await setup();
    const a = await makeTeam(s, 'Alpha');
    await makeTeam(s, 'Beta');
    await s.owner
      .post(teams(s.org.id, `/${a.id}/members`), { memberId: s.employee.membershipId })
      .expect(201);

    const all = (await s.employee.client.get(teams(s.org.id)).expect(200)).body.data;
    expect(all.items.map((t: { name: string }) => t.name)).toEqual(['Alpha', 'Beta']);
    const mine = (await s.employee.client.get(`${teams(s.org.id)}?mine=1`).expect(200)).body.data;
    expect(mine.items.map((t: { name: string }) => t.name)).toEqual(['Alpha']);
    expect(mine.items[0].isMember).toBe(true);
    const found = (await s.owner.get(`${teams(s.org.id)}?q=bet`).expect(200)).body.data;
    expect(found.total).toBe(1);
    const bySize = (await s.owner.get(`${teams(s.org.id)}?sort=members&order=desc`).expect(200))
      .body.data;
    expect(bySize.items[0].name).toBe('Alpha');
    expect((await s.owner.get(`${teams(s.org.id)}?sort=salary`)).status).toBe(422);
  });
});

describe('departments', () => {
  it('are managed by owners and admins only, with unique names', async () => {
    const s = await setup();
    const path = `/organizations/${s.org.id}/departments`;
    await s.admin.client.post(path, { name: 'Engineering', description: 'Builds' }).expect(201);
    const dup = await s.owner.post(path, { name: 'ENGINEERING' });
    expect(dup.status).toBe(409);
    for (const who of [s.lead, s.manager, s.employee, s.viewer]) {
      expect((await who.client.post(path, { name: 'Nope' })).status).toBe(403);
      expect((await who.client.get(path)).status).toBe(200);
    }
    const list = (await s.employee.client.get(path).expect(200)).body.data;
    expect(list.items[0]).toMatchObject({ name: 'Engineering', teamCount: 0, peopleCount: 0 });
  });
});
