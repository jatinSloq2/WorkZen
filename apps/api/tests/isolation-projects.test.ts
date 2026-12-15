import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { addMember, createOrg, resetDatabase, signedInClient } from './helpers';

/** Phase 4: project routes obey the same tenant wall. */
beforeEach(resetDatabase);

async function twoTenants() {
  const alice = await signedInClient('alice@a.example', 'Alice A');
  const orgA = await createOrg(alice, 'Tenant A');
  const aEmployee = await addMember(alice, orgA.id, 'emp@a.example', 'employee');
  const aProject = (
    await alice.post(`/organizations/${orgA.id}/projects`, { key: 'AAA', name: 'A project' })
  ).body.data.project;
  const aMilestone = (
    await alice.post(`/organizations/${orgA.id}/projects/${aProject.id}/milestones`, {
      name: 'Launch',
    })
  ).body.data.project.milestones[0];
  const bob = await signedInClient('bob@b.example', 'Bob B');
  const orgB = await createOrg(bob, 'Tenant B');
  return { alice, orgA, aEmployee, aProject, aMilestone, bob, orgB };
}

describe('projects', () => {
  it("answer 404 to B calling A's paths", async () => {
    const t = await twoTenants();
    const base = `/organizations/${t.orgA.id}/projects`;
    const one = `${base}/${t.aProject.id}`;
    const calls = [
      () => t.bob.get(base),
      () => t.bob.post(base, { key: 'HIJ', name: 'Hijack' }),
      () => t.bob.get(one),
      () => t.bob.patch(one, { name: 'Hacked' }),
      () => t.bob.post(`${one}/archive`),
      () => t.bob.post(`${one}/members`, { memberId: t.aEmployee.membershipId }),
      () => t.bob.post(`${one}/milestones`, { name: 'Sneaky' }),
      () => t.bob.patch(`${one}/milestones/${t.aMilestone.id}`, { completed: true }),
      () => t.bob.delete(`${one}/milestones/${t.aMilestone.id}`),
    ];
    for (const call of calls) {
      const res = await call();
      expect(res.status, `${res.request.method} ${res.request.url}`).toBe(404);
      expect(res.body.code).toBe('ORGANIZATION_NOT_FOUND');
    }
    expect(await prisma.project.count({ where: { organizationId: t.orgA.id } })).toBe(1);
    expect(await prisma.milestone.count({ where: { organizationId: t.orgA.id } })).toBe(1);
  });

  it("do not reach A's projects through B's own path", async () => {
    const t = await twoTenants();
    const base = `/organizations/${t.orgB.id}/projects`;
    const one = `${base}/${t.aProject.id}`;
    for (const res of [
      await t.bob.get(one),
      await t.bob.patch(one, { name: 'Hacked' }),
      await t.bob.post(`${one}/archive`),
      await t.bob.post(`${one}/milestones`, { name: 'Sneaky' }),
    ]) {
      expect(res.status).toBe(404);
    }
    expect((await t.bob.get(base).expect(200)).body.data.total).toBe(0);
    // The same key is free in B.
    await t.bob.post(base, { key: 'AAA', name: 'Mine' }).expect(201);
  });

  it('are enforced by the database as well as the code', async () => {
    const t = await twoTenants();
    const bProject = await prisma.project.create({
      data: { organizationId: t.orgB.id, key: 'BBB', name: 'B' },
    });
    const aTeam = await prisma.team.create({ data: { organizationId: t.orgA.id, name: 'Alpha' } });
    await expect(
      prisma.projectMember.create({
        data: {
          organizationId: t.orgB.id,
          projectId: bProject.id,
          memberId: t.aEmployee.membershipId,
        },
      }),
    ).rejects.toThrow();
    await expect(
      prisma.projectTeam.create({
        data: { organizationId: t.orgB.id, projectId: bProject.id, teamId: aTeam.id },
      }),
    ).rejects.toThrow();
    await expect(
      prisma.milestone.create({
        data: { organizationId: t.orgA.id, projectId: bProject.id, name: 'Wrong tenant' },
      }),
    ).rejects.toThrow();
  });
});
