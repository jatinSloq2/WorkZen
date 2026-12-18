import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { activityActions, addMember, createOrg, resetDatabase, resetKeepingUsers, signedInClient, openRules } from './helpers';

// The accounts of this file are made once and reused; every test still gets fresh workspaces.
beforeAll(resetDatabase);
beforeEach(resetKeepingUsers);

async function setup() {
  const owner = await signedInClient('owner@example.com', 'Olive Owner');
  const org = await createOrg(owner, 'Acme Studio');
  const admin = await addMember(owner, org.id, 'admin@example.com', 'admin', 'Adam Admin');
  const manager = await addMember(owner, org.id, 'manager@example.com', 'manager', 'Mia Manager');
  const employee = await addMember(owner, org.id, 'emp@example.com', 'employee', 'Eli Employee');
  const viewer = await addMember(owner, org.id, 'viewer@example.com', 'viewer', 'Vera Viewer');
  return { owner, org, admin, manager, employee, viewer };
}
type S = Awaited<ReturnType<typeof setup>>;

const base = (orgId: string) => `/organizations/${orgId}`;
const issues = (orgId: string, rest = '') => `${base(orgId)}/issues${rest}`;

type Issue = {
  id: string;
  key: string;
  parentId: string | null;
  level: number;
  canAddChildren: boolean;
  status: { id: string; category: string };
  progress: { total: number; done: number; percent: number } | null;
};

async function makeProject(s: S, key = 'WEB', extra: object = {}) {
  const res = await s.owner
    .post(`${base(s.org.id)}/projects`, { key, name: `Project ${key}`, ...extra })
    .expect(201);
  return res.body.data.project as { id: string; key: string };
}

async function meta(s: S) {
  await openRules(s.org.id);
  const res = await s.owner.get(issues(s.org.id, '/meta')).expect(200);
  const data = res.body.data as {
    types: { id: string; name: string; icon: string }[];
    statuses: { id: string; name: string; category: string }[];
  };
  return {
    epic: data.types.find((t) => t.name === 'Epic')!,
    done: data.statuses.find((x) => x.category === 'done')!,
    inProgress: data.statuses.find((x) => x.category === 'in_progress')!,
  };
}

async function make(s: S, body: object) {
  const res = await s.owner.post(issues(s.org.id), body).expect(201);
  return res.body.data.issue as Issue;
}
const fetchIssue = async (s: S, id: string) =>
  (await s.owner.get(issues(s.org.id, `/${id}`)).expect(200)).body.data.issue as Issue;

describe('epics and depth', () => {
  it('builds epic > story > subtask and refuses a fourth level', async () => {
    const s = await setup();
    const p = await makeProject(s);
    const m = await meta(s);
    const epic = await make(s, { projectId: p.id, title: 'Epic', typeId: m.epic.id });
    expect(epic.level).toBe(1);
    const story = await make(s, { parentId: epic.id, title: 'Story' });
    expect(story).toMatchObject({ level: 2, parentId: epic.id });
    const sub = await make(s, { parentId: story.id, title: 'Subtask' });
    expect(sub).toMatchObject({ level: 3, canAddChildren: false });

    const deep = await s.owner.post(issues(s.org.id), { parentId: sub.id, title: 'Too deep' });
    expect(deep.status).toBe(422);
    expect(deep.body.code).toBe('HIERARCHY_TOO_DEEP');
    expect(await prisma.issue.count({ where: { organizationId: s.org.id } })).toBe(3);
  });

  it('keeps an epic at the top level', async () => {
    const s = await setup();
    const p = await makeProject(s);
    const m = await meta(s);
    const task = await make(s, { projectId: p.id, title: 'Task' });
    const underTask = await s.owner.post(issues(s.org.id), {
      parentId: task.id,
      typeId: m.epic.id,
      title: 'Epic under a task',
    });
    expect(underTask.status).toBe(422);
    expect(underTask.body.code).toBe('EPIC_CANNOT_HAVE_PARENT');

    // Turning a child into an epic is refused for the same reason.
    const child = await make(s, { parentId: task.id, title: 'Child' });
    const retype = await s.owner.patch(issues(s.org.id, `/${child.id}`), { typeId: m.epic.id });
    expect(retype.status).toBe(422);
    expect(retype.body.code).toBe('EPIC_CANNOT_HAVE_PARENT');

    // A top-level task may become an epic, and then cannot be put under anything.
    await s.owner.patch(issues(s.org.id, `/${task.id}`), { typeId: m.epic.id }).expect(200);
    const other = await make(s, { projectId: p.id, title: 'Other' });
    const place = await s.owner.patch(issues(s.org.id, `/${task.id}`), { parentId: other.id });
    expect(place.status).toBe(422);
    expect(place.body.code).toBe('EPIC_CANNOT_HAVE_PARENT');
  });

  it('calculates epic progress from its children and does not store it', async () => {
    const s = await setup();
    const p = await makeProject(s);
    const m = await meta(s);
    const epic = await make(s, { projectId: p.id, title: 'Epic', typeId: m.epic.id });
    const kids = [];
    for (let i = 0; i < 4; i++)
      kids.push(await make(s, { parentId: epic.id, title: `Story ${i}` }));
    expect((await fetchIssue(s, epic.id)).progress).toEqual({ total: 4, done: 0, percent: 0 });

    for (const kid of kids.slice(0, 2)) {
      await s.owner
        .post(issues(s.org.id, `/${kid.id}/transition`), { statusId: m.done.id })
        .expect(200);
    }
    const detail = await fetchIssue(s, epic.id);
    expect(detail.progress).toEqual({ total: 4, done: 2, percent: 50 });

    const list = await s.owner.get(`${issues(s.org.id)}?topLevel=1`).expect(200);
    const row = list.body.data.items.find((i: { id: string }) => i.id === epic.id);
    expect(row.progress).toEqual({ total: 4, done: 2, percent: 50 });
    const children = await s.owner.get(`${issues(s.org.id)}?parentId=${epic.id}`).expect(200);
    expect(children.body.data.total).toBe(4);

    // A deleted child leaves the share.
    await s.owner.delete(issues(s.org.id, `/${kids[3]!.id}`)).expect(200);
    expect((await fetchIssue(s, epic.id)).progress).toEqual({ total: 3, done: 2, percent: 67 });
    // Nothing is stored on the row for it.
    expect(
      Object.keys(await prisma.issue.findFirstOrThrow({ where: { id: epic.id } })),
    ).not.toContain('progress');
  });
});

describe('moving an issue under another', () => {
  it('sets and clears the parent', async () => {
    const s = await setup();
    const p = await makeProject(s);
    const m = await meta(s);
    const epic = await make(s, { projectId: p.id, title: 'Epic', typeId: m.epic.id });
    const story = await make(s, { projectId: p.id, title: 'Story' });
    const put = await s.employee.client
      .patch(issues(s.org.id, `/${story.id}`), { parentId: epic.id })
      .expect(200);
    expect(put.body.data.issue.parent).toMatchObject({ id: epic.id });
    expect((await fetchIssue(s, epic.id)).progress).toMatchObject({ total: 1 });
    const cleared = await s.owner
      .patch(issues(s.org.id, `/${story.id}`), { parentId: null })
      .expect(200);
    expect(cleared.body.data.issue.parentId).toBeNull();
    expect((await fetchIssue(s, epic.id)).progress).toBeNull();
  });

  it('refuses loops, an overlong subtree and a parent from another project', async () => {
    const s = await setup();
    const p = await makeProject(s, 'WEB');
    const q = await makeProject(s, 'API');
    const task = await make(s, { projectId: p.id, title: 'Task' });
    const sub = await make(s, { parentId: task.id, title: 'Sub' });

    const self = await s.owner.patch(issues(s.org.id, `/${task.id}`), { parentId: task.id });
    expect(self.body.code).toBe('HIERARCHY_LOOP');
    const loop = await s.owner.patch(issues(s.org.id, `/${task.id}`), { parentId: sub.id });
    expect(loop.status).toBe(422);
    expect(loop.body.code).toBe('HIERARCHY_LOOP');

    // x has a child, so putting x under a level-2 issue would make four levels.
    const parent = await make(s, { projectId: p.id, title: 'Parent' });
    const level2 = await make(s, { parentId: parent.id, title: 'Level 2' });
    const x = await make(s, { projectId: p.id, title: 'Issue X' });
    await make(s, { parentId: x.id, title: 'X child' });
    const deep = await s.owner.patch(issues(s.org.id, `/${x.id}`), { parentId: level2.id });
    expect(deep.status).toBe(422);
    expect(deep.body.code).toBe('HIERARCHY_TOO_DEEP');
    await s.owner.patch(issues(s.org.id, `/${x.id}`), { parentId: parent.id }).expect(200);

    const foreign = await make(s, { projectId: q.id, title: 'Other project' });
    const wrong = await s.owner.patch(issues(s.org.id, `/${x.id}`), { parentId: foreign.id });
    expect(wrong.status).toBe(422);
  });

  it('lets viewers read but not change the hierarchy', async () => {
    const s = await setup();
    const p = await makeProject(s);
    const a = await make(s, { projectId: p.id, title: 'Issue A' });
    const b = await make(s, { projectId: p.id, title: 'Issue B' });
    const res = await s.viewer.client.patch(issues(s.org.id, `/${b.id}`), { parentId: a.id });
    expect(res.status).toBe(403);
  });
});

describe('closing a parent', () => {
  it('refuses Done while children are open, and allows it once they are done', async () => {
    const s = await setup();
    const p = await makeProject(s);
    const m = await meta(s);
    const parent = await make(s, { projectId: p.id, title: 'Parent' });
    const child = await make(s, { parentId: parent.id, title: 'Child' });

    const blocked = await s.owner.post(issues(s.org.id, `/${parent.id}/transition`), {
      statusId: m.done.id,
    });
    expect(blocked.status).toBe(409);
    expect(blocked.body.code).toBe('OPEN_CHILDREN');
    expect((await fetchIssue(s, parent.id)).status.category).toBe('backlog');

    // Other statuses are not affected by the rule.
    await s.owner
      .post(issues(s.org.id, `/${parent.id}/transition`), { statusId: m.inProgress.id })
      .expect(200);

    await s.owner
      .post(issues(s.org.id, `/${child.id}/transition`), { statusId: m.done.id })
      .expect(200);
    const ok = await s.owner
      .post(issues(s.org.id, `/${parent.id}/transition`), { statusId: m.done.id })
      .expect(200);
    expect(ok.body.data.issue.status.category).toBe('done');
    expect(await activityActions(s.org.id)).toContain('issue.transitioned');
  });

  it('lets an admin allow it per project, and nobody else', async () => {
    const s = await setup();
    const res = await s.manager.client
      .post(`${base(s.org.id)}/projects`, { key: 'MGR', name: 'Manager project' })
      .expect(201);
    const p = res.body.data.project as { id: string; allowDoneWithOpenChildren: boolean };
    expect(p.allowDoneWithOpenChildren).toBe(false);
    const m = await meta(s);

    // The manager runs the project but may not change this setting.
    const refused = await s.manager.client.patch(`${base(s.org.id)}/projects/${p.id}`, {
      allowDoneWithOpenChildren: true,
    });
    expect(refused.status).toBe(403);

    const parent = await make(s, { projectId: p.id, title: 'Parent' });
    await make(s, { parentId: parent.id, title: 'Open child' });
    const before = await s.owner.post(issues(s.org.id, `/${parent.id}/transition`), {
      statusId: m.done.id,
    });
    expect(before.status).toBe(409);

    const allowed = await s.admin.client
      .patch(`${base(s.org.id)}/projects/${p.id}`, { allowDoneWithOpenChildren: true })
      .expect(200);
    expect(allowed.body.data.project.allowDoneWithOpenChildren).toBe(true);
    await s.owner
      .post(issues(s.org.id, `/${parent.id}/transition`), { statusId: m.done.id })
      .expect(200);
  });
});

describe('the transition endpoint', () => {
  it('refuses viewers, unknown statuses and archived projects', async () => {
    const s = await setup();
    const p = await makeProject(s);
    const m = await meta(s);
    const a = await make(s, { projectId: p.id, title: 'Issue A' });
    const url = issues(s.org.id, `/${a.id}/transition`);

    expect((await s.viewer.client.post(url, { statusId: m.done.id })).status).toBe(403);
    const unknown = await s.owner.post(url, { statusId: '00000000-0000-4000-8000-000000000000' });
    expect(unknown.status).toBe(422);
    expect((await s.owner.post(url, { statusId: 'nope' })).status).toBe(422);
    // Same status again changes nothing and succeeds.
    await s.owner.post(url, { statusId: a.status.id }).expect(200);

    await s.owner.post(`${base(s.org.id)}/projects/${p.id}/archive`).expect(200);
    const archived = await s.owner.post(url, { statusId: m.done.id });
    expect(archived.status).toBe(409);
    expect(archived.body.code).toBe('PROJECT_ARCHIVED');
  });
});

describe('private projects and other workspaces', () => {
  it('hides a private project’s issues from a parent lookup by a non-member', async () => {
    const s = await setup();
    const priv = await makeProject(s, 'SEC', { visibility: 'private' });
    const secret = await make(s, { projectId: priv.id, title: 'Secret epic' });
    const open = await makeProject(s, 'PUB');

    const child = await s.employee.client.post(issues(s.org.id), {
      parentId: secret.id,
      title: 'Sneaky child',
    });
    expect(child.status).toBe(404);

    const mine = (
      await s.employee.client
        .post(issues(s.org.id), { projectId: open.id, title: 'Mine' })
        .expect(201)
    ).body.data.issue as Issue;
    const move = await s.employee.client.patch(issues(s.org.id, `/${mine.id}`), {
      parentId: secret.id,
    });
    expect(move.status).toBe(404);
    // The same answer as an id that does not exist at all.
    const missing = await s.employee.client.patch(issues(s.org.id, `/${mine.id}`), {
      parentId: '00000000-0000-4000-8000-000000000000',
    });
    expect(missing.status).toBe(404);
  });

  it('cannot use another workspace’s issue as a parent, in the API or the database', async () => {
    const s = await setup();
    const p = await makeProject(s);
    const theirs = await make(s, { projectId: p.id, title: 'Alpha issue' });

    const other = await signedInClient('other@example.com', 'Olga Other');
    const otherOrg = await createOrg(other, 'Beta Co');
    const otherProject = (
      await other.post(`${base(otherOrg.id)}/projects`, { key: 'BET', name: 'Beta' }).expect(201)
    ).body.data.project;
    const res = await other.post(issues(otherOrg.id), {
      parentId: theirs.id,
      title: 'Cross-tenant child',
    });
    expect(res.status).toBe(404);

    const type = await prisma.issueType.findFirstOrThrow({
      where: { organizationId: otherOrg.id },
    });
    const status = await prisma.issueStatus.findFirstOrThrow({
      where: { organizationId: otherOrg.id },
    });
    await expect(
      prisma.issue.create({
        data: {
          organizationId: otherOrg.id,
          projectId: otherProject.id,
          number: 500,
          typeId: type.id,
          statusId: status.id,
          title: 'Direct write',
          parentId: theirs.id,
        },
      }),
    ).rejects.toThrow();
  });
});
