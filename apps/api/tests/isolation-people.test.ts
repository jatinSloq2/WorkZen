import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { addMember, createOrg, resetDatabase, signedInClient } from './helpers';

/** Phase 3: the teams, departments, people and capacity routes obey the same tenant wall. */
beforeEach(resetDatabase);

async function twoTenants() {
  const alice = await signedInClient('alice@a.example', 'Alice A');
  const orgA = await createOrg(alice, 'Tenant A');
  const aEmployee = await addMember(alice, orgA.id, 'emp@a.example', 'employee');
  const aDept = (await alice.post(`/organizations/${orgA.id}/departments`, { name: 'Ops' })).body
    .data.department;
  const aTeam = (await alice.post(`/organizations/${orgA.id}/teams`, { name: 'Alpha' })).body.data
    .team;
  await alice
    .put(`/organizations/${orgA.id}/people/${aEmployee.membershipId}/capacity`, {
      hoursPerWeek: 40,
      effectiveFrom: '2026-01-05',
    })
    .expect(200);

  const bob = await signedInClient('bob@b.example', 'Bob B');
  const orgB = await createOrg(bob, 'Tenant B');
  const bEmployee = await addMember(bob, orgB.id, 'emp@b.example', 'employee');
  return { alice, orgA, aEmployee, aDept, aTeam, bob, orgB, bEmployee };
}

describe('teams, departments, people and capacity', () => {
  it("answer 404 to B calling A's paths", async () => {
    const t = await twoTenants();
    const o = t.orgA.id;
    const m = t.aEmployee.membershipId;
    const calls = [
      () => t.bob.get(`/organizations/${o}/teams`),
      () => t.bob.post(`/organizations/${o}/teams`, { name: 'Hijack' }),
      () => t.bob.get(`/organizations/${o}/teams/${t.aTeam.id}`),
      () => t.bob.delete(`/organizations/${o}/teams/${t.aTeam.id}`),
      () => t.bob.post(`/organizations/${o}/teams/${t.aTeam.id}/members`, { memberId: m }),
      () => t.bob.get(`/organizations/${o}/departments`),
      () => t.bob.delete(`/organizations/${o}/departments/${t.aDept.id}`),
      () => t.bob.get(`/organizations/${o}/people`),
      () => t.bob.get(`/organizations/${o}/people/${m}`),
      () => t.bob.patch(`/organizations/${o}/people/${m}`, { designation: 'Hacked' }),
      () => t.bob.get(`/organizations/${o}/people/${m}/capacity`),
      () =>
        t.bob.put(`/organizations/${o}/people/${m}/capacity`, {
          hoursPerWeek: 1,
          effectiveFrom: '2026-01-05',
        }),
    ];
    for (const call of calls) {
      const res = await call();
      expect(res.status, `${res.request.method} ${res.request.url}`).toBe(404);
      expect(res.body.code).toBe('ORGANIZATION_NOT_FOUND');
    }
    expect(await prisma.team.count({ where: { organizationId: o } })).toBe(1);
    expect(await prisma.department.count({ where: { organizationId: o } })).toBe(1);
    expect(await prisma.employeeCapacity.count({ where: { organizationId: o } })).toBe(1);
  });

  it("do not let B's ids reach A's records through B's own path", async () => {
    const t = await twoTenants();
    const base = `/organizations/${t.orgB.id}`;
    const bTeam = (await t.bob.post(`${base}/teams`, { name: 'Beta' })).body.data.team;
    expect((await t.bob.get(`${base}/teams/${t.aTeam.id}`)).status).toBe(404);
    expect((await t.bob.delete(`${base}/departments/${t.aDept.id}`)).status).toBe(404);
    expect((await t.bob.get(`${base}/people/${t.aEmployee.membershipId}`)).status).toBe(404);
    expect(
      (
        await t.bob.put(`${base}/people/${t.aEmployee.membershipId}/capacity`, {
          hoursPerWeek: 1,
          effectiveFrom: '2026-01-05',
        })
      ).status,
    ).toBe(404);
    // A member of A cannot be put on B's team, and a department of A cannot be used by B.
    const addForeign = await t.bob.post(`${base}/teams/${bTeam.id}/members`, {
      memberId: t.aEmployee.membershipId,
    });
    expect(addForeign.status).toBe(422);
    const useForeignDept = await t.bob.patch(`${base}/teams/${bTeam.id}`, {
      departmentId: t.aDept.id,
    });
    expect(useForeignDept.status).toBe(422);
    expect(await prisma.teamMember.count({ where: { teamId: bTeam.id } })).toBe(0);
  });

  it('are enforced by the database as well as the code', async () => {
    const t = await twoTenants();
    const bTeam = await prisma.team.create({ data: { organizationId: t.orgB.id, name: 'Beta' } });
    // A row that names B's team but A's member must be refused by the composite foreign key.
    await expect(
      prisma.teamMember.create({
        data: { organizationId: t.orgB.id, teamId: bTeam.id, memberId: t.aEmployee.membershipId },
      }),
    ).rejects.toThrow();
    await expect(
      prisma.employeeCapacity.create({
        data: {
          organizationId: t.orgB.id,
          memberId: t.aEmployee.membershipId,
          hoursPerWeek: 8,
          effectiveFrom: new Date('2026-01-05T00:00:00Z'),
        },
      }),
    ).rejects.toThrow();
  });
});
