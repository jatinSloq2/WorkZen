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
  const manager = await addMember(owner, org.id, 'manager@example.com', 'manager', 'Mia Manager');
  const manager2 = await addMember(owner, org.id, 'manager2@example.com', 'manager', 'Max Manager');
  const lead = await addMember(owner, org.id, 'lead@example.com', 'team_lead', 'Lena Lead');
  const employee = await addMember(owner, org.id, 'emp@example.com', 'employee', 'Eli Employee');
  const employee2 = await addMember(owner, org.id, 'emp2@example.com', 'employee', 'Ema Employee');
  const viewer = await addMember(owner, org.id, 'viewer@example.com', 'viewer', 'Vera Viewer');
  return { owner, org, admin, manager, manager2, lead, employee, employee2, viewer };
}
type S = Awaited<ReturnType<typeof setup>>;

const projects = (orgId: string, rest = '') => `/organizations/${orgId}/projects${rest}`;

async function makeProject(s: S, key: string, extra: object = {}) {
  const res = await s.owner
    .post(projects(s.org.id), { key, name: `Project ${key}`, ...extra })
    .expect(201);
  return res.body.data.project as { id: string; key: string; name: string };
}

describe('creating projects', () => {
  it('lets owners, admins and managers create, and refuses everyone else', async () => {
    const s = await setup();
    for (const [i, who] of [s.owner, s.admin.client, s.manager.client].entries()) {
      const res = await who.post(projects(s.org.id), { key: `OK${i}`, name: 'A project' });
      expect(res.status).toBe(201);
    }
    for (const who of [s.lead, s.employee, s.viewer]) {
      const res = await who.client.post(projects(s.org.id), { key: 'NOPE', name: 'Nope' });
      expect(res.status).toBe(403);
    }
    expect(await prisma.project.count()).toBe(3);
  });

  it('upper-cases the key, defaults the owner to the creator and logs it', async () => {
    const s = await setup();
    const res = await s.manager.client
      .post(projects(s.org.id), { key: 'web2', name: 'Website', priority: 'high' })
      .expect(201);
    const p = res.body.data.project;
    expect(p).toMatchObject({
      key: 'WEB2',
      visibility: 'public',
      status: 'active',
      priority: 'high',
      owner: { id: s.manager.membershipId, name: 'Mia Manager' },
      access: { canManage: true, canArchive: true, canChangeOwner: false },
    });
    expect(await activityActions(s.org.id)).toContain('project.created');
  });

  it('validates the key, the name and the dates', async () => {
    const s = await setup();
    for (const body of [
      { key: '1AB', name: 'Starts with a digit' },
      { key: 'A', name: 'Too short' },
      { key: 'ABCDEFGHIJK', name: 'Too long' },
      { key: 'A-B', name: 'Has a hyphen' },
      { key: 'OKK', name: 'x' },
      { key: 'OKK', name: 'Dates', startDate: '2026-05-10', targetDate: '2026-05-01' },
      { key: 'OKK', name: 'Dates', startDate: '2026-02-30' },
    ]) {
      expect((await s.owner.post(projects(s.org.id), body)).status, JSON.stringify(body)).toBe(422);
    }
  });

  it('refuses a duplicate key in any case, but allows it in another workspace', async () => {
    const s = await setup();
    await makeProject(s, 'WEB');
    const dup = await s.owner.post(projects(s.org.id), { key: 'web', name: 'Again' });
    expect(dup.status).toBe(409);
    expect(dup.body.code).toBe('PROJECT_KEY_TAKEN');
    expect(dup.body.errors.key).toBeDefined();

    const other = await signedInClient('other@example.com', 'Other Owner');
    const otherOrg = await createOrg(other, 'Other Co');
    await other.post(projects(otherOrg.id), { key: 'WEB', name: 'Theirs' }).expect(201);
  });

  it('only lets owners and admins name another owner, and only someone who can run projects', async () => {
    const s = await setup();
    const asManager = await s.manager.client.post(projects(s.org.id), {
      key: 'AAA',
      name: 'x1',
      ownerId: s.manager2.membershipId,
    });
    expect(asManager.status).toBe(403);

    const ok = await s.admin.client
      .post(projects(s.org.id), {
        key: 'AAA',
        name: 'Project',
        ownerId: s.manager2.membershipId,
        managerId: s.manager.membershipId,
      })
      .expect(201);
    expect(ok.body.data.project.owner.id).toBe(s.manager2.membershipId);
    expect(ok.body.data.project.manager.id).toBe(s.manager.membershipId);

    const bad = await s.admin.client.post(projects(s.org.id), {
      key: 'BBB',
      name: 'Project',
      ownerId: s.employee.membershipId,
    });
    expect(bad.status).toBe(422);
    expect(bad.body.code).toBe('PROJECT_RUNNER_NOT_ELIGIBLE');
  });
});

describe('private projects', () => {
  const names = (res: { body: { data: { items: { key: string }[] } } }) =>
    res.body.data.items.map((p) => p.key).sort();

  it('are hidden from people who are not in them, everywhere', async () => {
    const s = await setup();
    await makeProject(s, 'PUB');
    const secret = await makeProject(s, 'SEC', { visibility: 'private' });

    for (const who of [s.employee, s.employee2, s.lead, s.viewer, s.manager]) {
      expect(names(await who.client.get(projects(s.org.id)).expect(200))).toEqual(['PUB']);
      // Reading it answers exactly as if it did not exist.
      const read = await who.client.get(projects(s.org.id, `/${secret.id}`));
      expect(read.status).toBe(404);
      expect(read.body.code).toBe('PROJECT_NOT_FOUND');
      // Roles that may never edit get the same 403 for every id, so nothing leaks; roles that
      // may edit some projects (managers) get 404 for one they cannot see.
      for (const call of [
        () => who.client.patch(projects(s.org.id, `/${secret.id}`), { name: 'Hacked' }),
        () => who.client.post(projects(s.org.id, `/${secret.id}/archive`)),
        () =>
          who.client.post(projects(s.org.id, `/${secret.id}/members`), {
            memberId: who.membershipId,
          }),
        () => who.client.post(projects(s.org.id, `/${secret.id}/milestones`), { name: 'Sneaky' }),
      ]) {
        const res = await call();
        expect([403, 404], `${res.request.method} ${res.request.url}`).toContain(res.status);
        if (who === s.manager) expect(res.status).toBe(404);
      }
    }
    // A search cannot find it either.
    const found = await s.employee.client.get(`${projects(s.org.id)}?q=SEC`).expect(200);
    expect(found.body.data.total).toBe(0);

    // Owners and admins see everything.
    for (const who of [s.owner, s.admin.client]) {
      expect(names(await who.get(projects(s.org.id)).expect(200))).toEqual(['PUB', 'SEC']);
      await who.get(projects(s.org.id, `/${secret.id}`)).expect(200);
    }
    const unchanged = await prisma.project.findUniqueOrThrow({ where: { id: secret.id } });
    expect(unchanged.name).toBe('Project SEC');
  });

  it('are visible to their owner, manager, direct members and team members, and to nobody else', async () => {
    const s = await setup();
    const secret = await makeProject(s, 'SEC', {
      visibility: 'private',
      managerId: s.manager.membershipId,
    });
    const url = projects(s.org.id, `/${secret.id}`);

    // The manager assigned to it sees it, though they did not create it.
    await s.manager.client.get(url).expect(200);
    expect((await s.manager2.client.get(url)).status).toBe(404);

    // Adding a person directly reveals it to them, and removing them hides it again.
    await s.owner.post(`${url}/members`, { memberId: s.employee.membershipId }).expect(201);
    await s.employee.client.get(url).expect(200);
    expect(names(await s.employee.client.get(projects(s.org.id)).expect(200))).toEqual(['SEC']);
    await s.owner.delete(`${url}/members/${s.employee.membershipId}`).expect(200);
    expect((await s.employee.client.get(url)).status).toBe(404);

    // Assigning a team reveals it to the team's members.
    const team = (await s.owner.post(`/organizations/${s.org.id}/teams`, { name: 'Alpha' })).body
      .data.team;
    await s.owner
      .post(`/organizations/${s.org.id}/teams/${team.id}/members`, {
        memberId: s.employee2.membershipId,
      })
      .expect(201);
    expect((await s.employee2.client.get(url)).status).toBe(404);
    await s.owner.post(`${url}/teams`, { teamId: team.id }).expect(201);
    await s.employee2.client.get(url).expect(200);
    const asTeamMember = (await s.employee2.client.get(url)).body.data.project;
    expect(asTeamMember.isMember).toBe(true);
    // Taking the team off hides it again.
    await s.owner.delete(`${url}/teams/${team.id}`).expect(200);
    expect((await s.employee2.client.get(url)).status).toBe(404);
  });

  it('become hidden the moment a public project is made private', async () => {
    const s = await setup();
    const p = await makeProject(s, 'FLIP');
    await s.employee.client.get(projects(s.org.id, `/${p.id}`)).expect(200);
    await s.owner.patch(projects(s.org.id, `/${p.id}`), { visibility: 'private' }).expect(200);
    expect((await s.employee.client.get(projects(s.org.id, `/${p.id}`))).status).toBe(404);
  });
});

describe('managing projects', () => {
  it('lets a manager change only the projects they run', async () => {
    const s = await setup();
    const mine = await makeProject(s, 'MINE', { managerId: s.manager.membershipId });
    const theirs = await makeProject(s, 'THEIRS', { managerId: s.manager2.membershipId });

    await s.manager.client
      .patch(projects(s.org.id, `/${mine.id}`), { name: 'Renamed', status: 'on_hold' })
      .expect(200);
    const res = await s.manager.client.patch(projects(s.org.id, `/${theirs.id}`), {
      name: 'Hijack',
    });
    expect(res.status).toBe(403);
    expect((await s.manager.client.post(projects(s.org.id, `/${theirs.id}/archive`))).status).toBe(
      403,
    );
    // They can still read it, since it is public.
    const read = (await s.manager.client.get(projects(s.org.id, `/${theirs.id}`)).expect(200)).body
      .data.project;
    expect(read.access.canManage).toBe(false);

    // And nobody below manager can change anything.
    for (const who of [s.lead, s.employee, s.viewer]) {
      expect(
        (await who.client.patch(projects(s.org.id, `/${mine.id}`), { name: 'x2' })).status,
      ).toBe(403);
    }
  });

  it('only lets owners and admins hand a project to a new owner', async () => {
    const s = await setup();
    const p = await makeProject(s, 'OWN', { ownerId: s.manager.membershipId });
    const url = projects(s.org.id, `/${p.id}`);
    expect((await s.manager.client.patch(url, { ownerId: s.manager2.membershipId })).status).toBe(
      403,
    );
    const ok = await s.admin.client.patch(url, { ownerId: s.manager2.membershipId }).expect(200);
    expect(ok.body.data.project.owner.id).toBe(s.manager2.membershipId);
    expect((await s.admin.client.patch(url, { ownerId: s.employee.membershipId })).status).toBe(
      422,
    );
  });

  it('checks the date order against what the project already holds', async () => {
    const s = await setup();
    const p = await makeProject(s, 'DATE', { startDate: '2026-03-01', targetDate: '2026-06-01' });
    const url = projects(s.org.id, `/${p.id}`);
    const early = await s.owner.patch(url, { targetDate: '2026-02-01' });
    expect(early.status).toBe(422);
    expect(early.body.errors.targetDate).toBeDefined();
    expect((await s.owner.patch(url, { startDate: '2026-07-01' })).status).toBe(422);
    const cleared = await s.owner.patch(url, { targetDate: null }).expect(200);
    expect(cleared.body.data.project.targetDate).toBeNull();
  });

  it('archives and restores, hides archived ones by default and freezes them', async () => {
    const s = await setup();
    const p = await makeProject(s, 'OLD');
    await makeProject(s, 'LIVE');
    const url = projects(s.org.id, `/${p.id}`);

    await s.employee.client.post(`${url}/archive`).expect(403);
    const archived = (await s.owner.post(`${url}/archive`).expect(200)).body.data.project;
    expect(archived.archivedAt).not.toBeNull();
    expect((await s.owner.post(`${url}/archive`)).status).toBe(409);

    const live = (await s.employee.client.get(projects(s.org.id)).expect(200)).body.data.items;
    expect(live.map((x: { key: string }) => x.key)).toEqual(['LIVE']);
    const only = (await s.employee.client.get(`${projects(s.org.id)}?archived=1`).expect(200)).body
      .data.items;
    expect(only.map((x: { key: string }) => x.key)).toEqual(['OLD']);

    // Frozen: nothing but restoring is allowed.
    for (const res of [
      await s.owner.patch(url, { name: 'Edited' }),
      await s.owner.post(`${url}/members`, { memberId: s.employee.membershipId }),
      await s.owner.post(`${url}/milestones`, { name: 'Late' }),
    ]) {
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('PROJECT_ARCHIVED');
    }
    await s.owner.post(`${url}/unarchive`).expect(200);
    await s.owner.patch(url, { name: 'Edited' }).expect(200);
    expect(await activityActions(s.org.id)).toEqual(
      expect.arrayContaining(['project.archived', 'project.unarchived', 'project.updated']),
    );
  });

  it('lists with search, filters, "mine" and sorting', async () => {
    const s = await setup();
    await makeProject(s, 'ALP', { name: 'Alpha site', priority: 'urgent' });
    await makeProject(s, 'BET', { name: 'Beta app', status: 'planning' });
    await makeProject(s, 'GAM', {
      name: 'Gamma',
      visibility: 'private',
      managerId: s.manager.membershipId,
    });

    const keys = async (qs: string, who = s.owner) =>
      (await who.get(`${projects(s.org.id)}${qs}`).expect(200)).body.data.items.map(
        (p: { key: string }) => p.key,
      );
    expect(await keys('')).toEqual(['ALP', 'BET', 'GAM']);
    expect(await keys('?q=beta')).toEqual(['BET']);
    expect(await keys('?q=gam')).toEqual(['GAM']);
    expect(await keys('?status=planning')).toEqual(['BET']);
    expect(await keys('?priority=urgent')).toEqual(['ALP']);
    expect(await keys('?visibility=private')).toEqual(['GAM']);
    expect(await keys('?sort=key&order=desc')).toEqual(['GAM', 'BET', 'ALP']);
    expect(await keys('?mine=1', s.manager.client)).toEqual(['GAM']);
    expect((await s.owner.get(`${projects(s.org.id)}?sort=salary`)).status).toBe(422);
  });
});

describe('project people', () => {
  it('adds and removes members and teams, refusing duplicates and strangers', async () => {
    const s = await setup();
    const p = await makeProject(s, 'PPL');
    const url = projects(s.org.id, `/${p.id}`);
    const team = (await s.owner.post(`/organizations/${s.org.id}/teams`, { name: 'Alpha' })).body
      .data.team;

    const added = await s.owner
      .post(`${url}/members`, { memberId: s.employee.membershipId })
      .expect(201);
    expect(added.body.data.project.members.map((m: { name: string }) => m.name)).toEqual([
      'Eli Employee',
    ]);
    expect(added.body.data.project.memberCount).toBe(1);
    const dup = await s.owner.post(`${url}/members`, { memberId: s.employee.membershipId });
    expect(dup.status).toBe(409);
    expect(dup.body.code).toBe('ALREADY_MEMBER');
    await s.owner.post(`${url}/members`, { memberId: s.viewer.membershipId }).expect(201);

    await s.owner.post(`${url}/teams`, { teamId: team.id }).expect(201);
    expect((await s.owner.post(`${url}/teams`, { teamId: team.id })).status).toBe(409);

    const other = await signedInClient('other@example.com', 'Other Owner');
    const otherOrg = await createOrg(other, 'Other Co');
    const foreignTeam = (await other.post(`/organizations/${otherOrg.id}/teams`, { name: 'Zed' }))
      .body.data.team;
    const foreignMember = await prisma.organizationMember.findFirstOrThrow({
      where: { organizationId: otherOrg.id },
    });
    expect((await s.owner.post(`${url}/teams`, { teamId: foreignTeam.id })).status).toBe(422);
    expect((await s.owner.post(`${url}/members`, { memberId: foreignMember.id })).status).toBe(422);

    await s.owner.delete(`${url}/members/${s.employee.membershipId}`).expect(200);
    expect((await s.owner.delete(`${url}/members/${s.employee.membershipId}`)).status).toBe(404);
    const detail = (await s.owner.delete(`${url}/teams/${team.id}`).expect(200)).body.data.project;
    expect(detail.teams).toEqual([]);
    expect(await activityActions(s.org.id)).toEqual(
      expect.arrayContaining([
        'project.member_added',
        'project.member_removed',
        'project.team_added',
        'project.team_removed',
      ]),
    );
  });

  it('hides emails from people who cannot manage members', async () => {
    const s = await setup();
    const p = await makeProject(s, 'EML');
    const url = projects(s.org.id, `/${p.id}`);
    await s.owner.post(`${url}/members`, { memberId: s.employee.membershipId }).expect(201);
    const asEmployee = (await s.employee2.client.get(url).expect(200)).body.data.project;
    expect(asEmployee.members[0].email).toBeNull();
    const asOwner = (await s.owner.get(url).expect(200)).body.data.project;
    expect(asOwner.members[0].email).toBe('emp@example.com');
  });

  it('removes project links when a person or a team is removed', async () => {
    const s = await setup();
    const p = await makeProject(s, 'CAS');
    const url = projects(s.org.id, `/${p.id}`);
    const team = (await s.owner.post(`/organizations/${s.org.id}/teams`, { name: 'Alpha' })).body
      .data.team;
    await s.owner.post(`${url}/members`, { memberId: s.employee.membershipId }).expect(201);
    await s.owner.post(`${url}/teams`, { teamId: team.id }).expect(201);
    await s.owner
      .delete(`/organizations/${s.org.id}/members/${s.employee.membershipId}`)
      .expect(200);
    await s.owner.delete(`/organizations/${s.org.id}/teams/${team.id}`).expect(200);
    expect(await prisma.projectMember.count({ where: { projectId: p.id } })).toBe(0);
    expect(await prisma.projectTeam.count({ where: { projectId: p.id } })).toBe(0);
  });
});

describe('milestones', () => {
  it('adds, orders, completes, reopens, edits and deletes', async () => {
    const s = await setup();
    const p = await makeProject(s, 'MIL');
    const url = projects(s.org.id, `/${p.id}/milestones`);

    await s.owner.post(url, { name: 'Undated' }).expect(201);
    await s.owner.post(url, { name: 'Later', dueDate: '2999-01-01' }).expect(201);
    const res = await s.owner
      .post(url, { name: 'Earlier', dueDate: '2998-01-01', description: 'First' })
      .expect(201);
    const ms = res.body.data.project.milestones;
    expect(ms.map((m: { name: string }) => m.name)).toEqual(['Earlier', 'Later', 'Undated']);
    expect(res.body.data.project.milestoneCount).toBe(3);

    const id = ms[0].id;
    const done = await s.owner.patch(`${url}/${id}`, { completed: true }).expect(200);
    expect(done.body.data.project.milestonesDone).toBe(1);
    expect(done.body.data.project.milestones[0].completedAt).not.toBeNull();
    const reopened = await s.owner
      .patch(`${url}/${id}`, { completed: false, name: 'Renamed' })
      .expect(200);
    expect(reopened.body.data.project.milestonesDone).toBe(0);
    expect(reopened.body.data.project.milestones[0].name).toBe('Renamed');

    const cleared = await s.owner.patch(`${url}/${id}`, { dueDate: null }).expect(200);
    expect(cleared.body.data.project.milestones.at(-1).name).toBe('Renamed');

    await s.owner.delete(`${url}/${id}`).expect(200);
    expect((await s.owner.delete(`${url}/${id}`)).status).toBe(404);
    expect(await activityActions(s.org.id)).toEqual(
      expect.arrayContaining([
        'milestone.created',
        'milestone.updated',
        'milestone.completed',
        'milestone.reopened',
        'milestone.deleted',
      ]),
    );
  });

  it('flags a past, unfinished milestone as overdue without changing anything else', async () => {
    const s = await setup();
    const p = await makeProject(s, 'LAT');
    const url = projects(s.org.id, `/${p.id}/milestones`);
    const res = await s.owner.post(url, { name: 'Old', dueDate: '2001-01-01' }).expect(201);
    const m = res.body.data.project.milestones[0];
    expect(m.overdue).toBe(true);
    expect(res.body.data.project.status).toBe('active');
    const done = await s.owner.patch(`${url}/${m.id}`, { completed: true }).expect(200);
    expect(done.body.data.project.milestones[0].overdue).toBe(false);
  });

  it('is managed only by people who can manage the project, and validated', async () => {
    const s = await setup();
    const p = await makeProject(s, 'VAL', { managerId: s.manager.membershipId });
    const url = projects(s.org.id, `/${p.id}/milestones`);
    expect((await s.employee.client.post(url, { name: 'Nope' })).status).toBe(403);
    expect((await s.manager2.client.post(url, { name: 'Nope' })).status).toBe(403);
    await s.manager.client.post(url, { name: 'Fine' }).expect(201);
    expect((await s.owner.post(url, { name: 'x' })).status).toBe(422);
    expect((await s.owner.post(url, { name: 'Bad date', dueDate: '2026-13-01' })).status).toBe(422);
    expect((await s.owner.patch(`${url}/anything`, {})).status).toBe(422);
  });
});

describe('the overview', () => {
  it('counts only the projects the viewer may see', async () => {
    const s = await setup();
    await makeProject(s, 'PUB');
    await makeProject(s, 'SEC', { visibility: 'private' });
    const count = async (who: {
      get: (p: string) => Promise<{
        body: { data: { overview: { projectCount: number; recentProjects: { key: string }[] } } };
      }>;
    }) => (await who.get(`/organizations/${s.org.id}/overview`)).body.data.overview;
    const asOwner = await count(s.owner);
    expect(asOwner.projectCount).toBe(2);
    const asEmployee = await count(s.employee.client);
    expect(asEmployee.projectCount).toBe(1);
    expect(asEmployee.recentProjects.map((p) => p.key)).toEqual(['PUB']);
  });
});

describe('who runs a project', () => {
  it('cannot be removed or moved to a role that cannot run projects until they hand it over', async () => {
    const s = await setup();
    const p = await makeProject(s, 'RUN', { managerId: s.manager.membershipId });

    const demote = await s.owner.patch(
      `/organizations/${s.org.id}/members/${s.manager.membershipId}`,
      { role: 'employee' },
    );
    expect(demote.status).toBe(409);
    expect(demote.body.code).toBe('MEMBER_RUNS_PROJECTS');
    const remove = await s.owner.delete(
      `/organizations/${s.org.id}/members/${s.manager.membershipId}`,
    );
    expect(remove.status).toBe(409);

    await s.owner.patch(projects(s.org.id, `/${p.id}`), { managerId: null }).expect(200);
    await s.owner
      .patch(`/organizations/${s.org.id}/members/${s.manager.membershipId}`, { role: 'employee' })
      .expect(200);
  });

  it('lets an archived project go without blocking', async () => {
    const s = await setup();
    const p = await makeProject(s, 'ARC', { managerId: s.manager.membershipId });
    await s.owner.post(projects(s.org.id, `/${p.id}/archive`)).expect(200);
    await s.owner
      .delete(`/organizations/${s.org.id}/members/${s.manager.membershipId}`)
      .expect(200);
    const after = (await s.owner.get(`${projects(s.org.id)}?archived=1`).expect(200)).body.data
      .items[0];
    expect(after.manager).toBeNull();
  });
});
