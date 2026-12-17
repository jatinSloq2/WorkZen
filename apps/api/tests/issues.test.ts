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

const base = (orgId: string) => `/organizations/${orgId}`;
const issues = (orgId: string, rest = '') => `${base(orgId)}/issues${rest}`;

async function makeProject(s: S, key = 'WEB', extra: object = {}) {
  const res = await s.owner
    .post(`${base(s.org.id)}/projects`, { key, name: `Project ${key}`, ...extra })
    .expect(201);
  return res.body.data.project as { id: string; key: string };
}

async function makeIssue(
  s: S,
  projectId: string,
  title = 'Fix the login page',
  extra: object = {},
) {
  const res = await s.owner.post(issues(s.org.id), { projectId, title, ...extra }).expect(201);
  return res.body.data.issue as {
    id: string;
    key: string;
    number: number;
    status: { id: string; name: string; category: string };
    type: { id: string; name: string };
  };
}

async function meta(s: S) {
  const res = await s.owner.get(issues(s.org.id, '/meta')).expect(200);
  return res.body.data as {
    types: { id: string; name: string }[];
    statuses: { id: string; name: string; category: string }[];
    labels: { id: string; name: string }[];
  };
}

describe('workspace defaults', () => {
  it('gives every new workspace the five issue types and the six default statuses', async () => {
    const s = await setup();
    const m = await meta(s);
    expect(m.types.map((t) => t.name)).toEqual(['Task', 'Bug', 'Feature', 'Improvement', 'Epic']);
    expect(m.statuses.map((x) => x.name)).toEqual([
      'Backlog',
      'To Do',
      'In Progress',
      'In Review',
      'Testing',
      'Done',
    ]);
    expect(m.statuses.map((x) => x.category)).toEqual([
      'backlog',
      'todo',
      'in_progress',
      'in_review',
      'testing',
      'done',
    ]);
  });
});

describe('numbering', () => {
  it('numbers issues 1, 2, 3 in a project, with the project key', async () => {
    const s = await setup();
    const p = await makeProject(s, 'WEB');
    const a = await makeIssue(s, p.id, 'First');
    const b = await makeIssue(s, p.id, 'Second');
    expect([a.key, b.key]).toEqual(['WEB-1', 'WEB-2']);
    const other = await makeProject(s, 'API');
    expect((await makeIssue(s, other.id, 'Other project')).key).toBe('API-1');
  });

  it('never gives two issues created at the same moment the same number', async () => {
    const s = await setup();
    const p = await makeProject(s, 'RACE');
    const results = await Promise.all(
      Array.from({ length: 12 }, (_, i) =>
        s.owner.post(issues(s.org.id), { projectId: p.id, title: `Parallel ${i}` }),
      ),
    );
    expect(results.map((r) => r.status)).toEqual(Array(12).fill(201));
    const numbers = results.map((r) => r.body.data.issue.number as number).sort((a, b) => a - b);
    expect(numbers).toEqual(Array.from({ length: 12 }, (_, i) => i + 1));
  });

  it('does not reuse the number of a deleted issue', async () => {
    const s = await setup();
    const p = await makeProject(s, 'GAP');
    const a = await makeIssue(s, p.id, 'Doomed');
    await s.owner.delete(issues(s.org.id, `/${a.id}`)).expect(200);
    expect((await makeIssue(s, p.id, 'Next')).key).toBe('GAP-2');
  });
});

describe('creating issues', () => {
  it('lets everyone but viewers create, and logs it', async () => {
    const s = await setup();
    const p = await makeProject(s);
    for (const who of [s.admin, s.manager, s.lead, s.employee]) {
      const res = await who.client.post(issues(s.org.id), { projectId: p.id, title: 'Some work' });
      expect(res.status).toBe(201);
    }
    const viewer = await s.viewer.client.post(issues(s.org.id), { projectId: p.id, title: 'Nope' });
    expect(viewer.status).toBe(403);
    expect(await activityActions(s.org.id)).toContain('issue.created');
  });

  it('defaults to Task, Backlog, medium priority, with the creator as reporter', async () => {
    const s = await setup();
    const p = await makeProject(s);
    const res = await s.employee.client
      .post(issues(s.org.id), { projectId: p.id, title: 'Write the docs' })
      .expect(201);
    expect(res.body.data.issue).toMatchObject({
      type: { name: 'Task' },
      status: { name: 'Backlog', category: 'backlog' },
      priority: 'medium',
      assignee: null,
      reporter: { id: s.employee.membershipId, name: 'Eli Employee' },
      overdue: false,
    });
  });

  it('validates the title, dates and estimate', async () => {
    const s = await setup();
    const p = await makeProject(s);
    for (const body of [
      { title: 'x' },
      { title: 'Fine', startDate: '2026-05-10', dueDate: '2026-05-01' },
      { title: 'Fine', dueDate: '2026-02-30' },
      { title: 'Fine', estimateHours: -1 },
      { title: 'Fine', estimateHours: 1.234 },
      { title: 'Fine', priority: 'whenever' },
    ]) {
      const res = await s.owner.post(issues(s.org.id), { projectId: p.id, ...body });
      expect(res.status, JSON.stringify(body)).toBe(422);
    }
    expect((await s.owner.post(issues(s.org.id), { title: 'No project' })).status).toBe(422);
  });

  it('starts only in Backlog or To Do', async () => {
    const s = await setup();
    const p = await makeProject(s);
    const m = await meta(s);
    const todo = m.statuses.find((x) => x.category === 'todo')!;
    const done = m.statuses.find((x) => x.category === 'done')!;
    const ok = await makeIssue(s, p.id, 'Ready to go', { statusId: todo.id });
    expect(ok.status.name).toBe('To Do');
    const bad = await s.owner.post(issues(s.org.id), {
      projectId: p.id,
      title: 'Already done',
      statusId: done.id,
    });
    expect(bad.status).toBe(422);
  });

  it('refuses an archived project, and a project the person cannot see', async () => {
    const s = await setup();
    const p = await makeProject(s, 'OLD');
    await s.owner.post(`${base(s.org.id)}/projects/${p.id}/archive`).expect(200);
    const archived = await s.owner.post(issues(s.org.id), { projectId: p.id, title: 'Too late' });
    expect(archived.status).toBe(409);
    expect(archived.body.code).toBe('PROJECT_ARCHIVED');

    const secret = await makeProject(s, 'SEC', { visibility: 'private' });
    const hidden = await s.employee.client.post(issues(s.org.id), {
      projectId: secret.id,
      title: 'Sneaky',
    });
    expect(hidden.status).toBe(404);
  });

  it('applies labels and refuses labels from another workspace', async () => {
    const s = await setup();
    const p = await makeProject(s);
    const label = (
      await s.owner.post(`${base(s.org.id)}/labels`, { name: 'urgent-fix', color: '#ff0000' })
    ).body.data.label;
    const issue = await s.owner
      .post(issues(s.org.id), { projectId: p.id, title: 'Labelled', labelIds: [label.id] })
      .expect(201);
    expect(issue.body.data.issue.labels).toEqual([
      { id: label.id, name: 'urgent-fix', color: '#FF0000' },
    ]);

    const other = await signedInClient('other@example.com', 'Other Owner');
    const otherOrg = await createOrg(other, 'Other Co');
    const foreign = (
      await other.post(`${base(otherOrg.id)}/labels`, { name: 'theirs', color: '#00ff00' })
    ).body.data.label;
    const res = await s.owner.post(issues(s.org.id), {
      projectId: p.id,
      title: 'Stolen label',
      labelIds: [foreign.id],
    });
    expect(res.status).toBe(422);
  });
});

describe('finding an issue', () => {
  it('opens an issue by id or by key, in any case', async () => {
    const s = await setup();
    const p = await makeProject(s, 'WEB');
    const a = await makeIssue(s, p.id);
    for (const ref of [a.id, 'WEB-1', 'web-1']) {
      const res = await s.employee.client.get(issues(s.org.id, `/${ref}`));
      expect(res.status, ref).toBe(200);
      expect(res.body.data.issue.id).toBe(a.id);
    }
    expect((await s.owner.get(issues(s.org.id, '/WEB-99'))).status).toBe(404);
    expect((await s.owner.get(issues(s.org.id, '/nonsense'))).status).toBe(404);
  });
});

describe('editing issues', () => {
  it('changes fields and records which ones', async () => {
    const s = await setup();
    const p = await makeProject(s);
    const a = await makeIssue(s, p.id);
    const m = await meta(s);
    const bug = m.types.find((t) => t.name === 'Bug')!;
    const res = await s.employee.client
      .patch(issues(s.org.id, `/${a.key}`), {
        title: 'Fix the login page on mobile',
        priority: 'urgent',
        typeId: bug.id,
        dueDate: '2026-01-10',
        estimateHours: 3.5,
        description: 'It breaks under 400px.',
      })
      .expect(200);
    expect(res.body.data.issue).toMatchObject({
      title: 'Fix the login page on mobile',
      priority: 'urgent',
      type: { name: 'Bug' },
      dueDate: '2026-01-10',
      estimateHours: 3.5,
      description: 'It breaks under 400px.',
    });
    const log = await prisma.activityLog.findFirstOrThrow({
      where: { organizationId: s.org.id, action: 'issue.updated' },
    });
    expect((log.metadata as { fields: string[] }).fields).toEqual(
      expect.arrayContaining(['title', 'priority', 'type', 'due date', 'estimate', 'description']),
    );
  });

  it('clears optional fields with null and checks dates against what is stored', async () => {
    const s = await setup();
    const p = await makeProject(s);
    const a = await makeIssue(s, p.id, 'Dated', { dueDate: '2026-06-01', estimateHours: 2 });
    const cleared = await s.owner
      .patch(issues(s.org.id, `/${a.id}`), { dueDate: null, estimateHours: null })
      .expect(200);
    expect(cleared.body.data.issue).toMatchObject({ dueDate: null, estimateHours: null });
    await s.owner.patch(issues(s.org.id, `/${a.id}`), { startDate: '2026-06-10' }).expect(200);
    const bad = await s.owner.patch(issues(s.org.id, `/${a.id}`), { dueDate: '2026-06-01' });
    expect(bad.status).toBe(422);
  });

  it('refuses viewers, and anything in an archived project', async () => {
    const s = await setup();
    const p = await makeProject(s);
    const a = await makeIssue(s, p.id);
    const viewer = await s.viewer.client.patch(issues(s.org.id, `/${a.id}`), { priority: 'low' });
    expect(viewer.status).toBe(403);

    await s.owner.post(`${base(s.org.id)}/projects/${p.id}/archive`).expect(200);
    const res = await s.owner.patch(issues(s.org.id, `/${a.id}`), { priority: 'low' });
    expect(res.status).toBe(409);
    const read = await s.owner.get(issues(s.org.id, `/${a.id}`)).expect(200);
    expect(read.body.data.issue.access).toMatchObject({ canEdit: false, canAssign: false });
  });

  it('replaces the label set', async () => {
    const s = await setup();
    const p = await makeProject(s);
    const l1 = (await s.owner.post(`${base(s.org.id)}/labels`, { name: 'one' })).body.data.label;
    const l2 = (await s.owner.post(`${base(s.org.id)}/labels`, { name: 'two' })).body.data.label;
    const a = await makeIssue(s, p.id, 'Labelled', { labelIds: [l1.id] });
    const res = await s.owner
      .patch(issues(s.org.id, `/${a.id}`), { labelIds: [l2.id] })
      .expect(200);
    expect(res.body.data.issue.labels.map((l: { name: string }) => l.name)).toEqual(['two']);
    const none = await s.owner.patch(issues(s.org.id, `/${a.id}`), { labelIds: [] }).expect(200);
    expect(none.body.data.issue.labels).toEqual([]);
  });
});

describe('assigning issues', () => {
  it('lets owners and admins assign anyone who can do the work', async () => {
    const s = await setup();
    const p = await makeProject(s);
    const a = await makeIssue(s, p.id);
    const res = await s.admin.client
      .post(issues(s.org.id, `/${a.id}/assign`), { assigneeId: s.employee.membershipId })
      .expect(200);
    expect(res.body.data.issue.assignee).toEqual({
      id: s.employee.membershipId,
      name: 'Eli Employee',
    });
    const undo = await s.admin.client
      .post(issues(s.org.id, `/${a.id}/assign`), { assigneeId: null })
      .expect(200);
    expect(undo.body.data.issue.assignee).toBeNull();

    const toViewer = await s.admin.client.post(issues(s.org.id, `/${a.id}/assign`), {
      assigneeId: s.viewer.membershipId,
    });
    expect(toViewer.status).toBe(422);
    expect(toViewer.body.code).toBe('ASSIGNEE_NOT_ELIGIBLE');
  });

  it('keeps the history: every change names who it was from and to', async () => {
    const s = await setup();
    const p = await makeProject(s);
    const a = await makeIssue(s, p.id);
    for (const to of [s.employee, s.employee2]) {
      await s.owner
        .post(issues(s.org.id, `/${a.id}/assign`), { assigneeId: to.membershipId })
        .expect(200);
    }
    const logs = await prisma.activityLog.findMany({
      where: { organizationId: s.org.id, action: 'issue.assigned', resourceId: a.id },
      orderBy: { createdAt: 'asc' },
    });
    const trail = logs.map((l) => {
      const m = l.metadata as { from: { name: string } | null; to: { name: string } | null };
      return [m.from?.name ?? null, m.to?.name ?? null];
    });
    expect(trail).toEqual([
      [null, 'Eli Employee'],
      ['Eli Employee', 'Ema Employee'],
    ]);
  });

  it('lets an employee assign only themselves, and remove only themselves', async () => {
    const s = await setup();
    const p = await makeProject(s);
    const a = await makeIssue(s, p.id);
    const other = await s.employee.client.post(issues(s.org.id, `/${a.id}/assign`), {
      assigneeId: s.employee2.membershipId,
    });
    expect(other.status).toBe(403);
    const self = await s.employee.client
      .post(issues(s.org.id, `/${a.id}/assign`), { assigneeId: s.employee.membershipId })
      .expect(200);
    expect(self.body.data.issue.access.assignSelfOnly).toBe(true);

    await s.owner
      .post(issues(s.org.id, `/${a.id}/assign`), { assigneeId: s.employee2.membershipId })
      .expect(200);
    const steal = await s.employee.client.post(issues(s.org.id, `/${a.id}/assign`), {
      assigneeId: null,
    });
    expect(steal.status).toBe(403);
  });

  it('lets a team lead assign only within their own teams', async () => {
    const s = await setup();
    const p = await makeProject(s);
    const a = await makeIssue(s, p.id);
    const team = (await s.owner.post(`${base(s.org.id)}/teams`, { name: 'Platform' }).expect(201))
      .body.data.team;
    await s.owner
      .post(`${base(s.org.id)}/teams/${team.id}/members`, {
        memberId: s.lead.membershipId,
        role: 'lead',
      })
      .expect(201);
    await s.owner
      .post(`${base(s.org.id)}/teams/${team.id}/members`, { memberId: s.employee.membershipId })
      .expect(201);

    const inTeam = await s.lead.client.post(issues(s.org.id, `/${a.id}/assign`), {
      assigneeId: s.employee.membershipId,
    });
    expect(inTeam.status).toBe(200);
    const outside = await s.lead.client.post(issues(s.org.id, `/${a.id}/assign`), {
      assigneeId: s.employee2.membershipId,
    });
    expect(outside.status).toBe(403);
    const self = await s.lead.client.post(issues(s.org.id, `/${a.id}/assign`), {
      assigneeId: s.lead.membershipId,
    });
    expect(self.status).toBe(200);
  });

  it('lets a manager assign only in projects they belong to', async () => {
    const s = await setup();
    const p = await makeProject(s);
    const a = await makeIssue(s, p.id);
    const outside = await s.manager2.client.post(issues(s.org.id, `/${a.id}/assign`), {
      assigneeId: s.employee.membershipId,
    });
    expect(outside.status).toBe(403);

    await s.owner
      .post(`${base(s.org.id)}/projects/${p.id}/members`, { memberId: s.manager2.membershipId })
      .expect(201);
    const inside = await s.manager2.client.post(issues(s.org.id, `/${a.id}/assign`), {
      assigneeId: s.employee.membershipId,
    });
    expect(inside.status).toBe(200);
  });

  it('refuses to assign someone who cannot see a private project', async () => {
    const s = await setup();
    const p = await makeProject(s, 'PRV', { visibility: 'private' });
    const a = await makeIssue(s, p.id);
    const res = await s.owner.post(issues(s.org.id, `/${a.id}/assign`), {
      assigneeId: s.employee.membershipId,
    });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe('ASSIGNEE_CANNOT_SEE_PROJECT');

    await s.owner
      .post(`${base(s.org.id)}/projects/${p.id}/members`, { memberId: s.employee.membershipId })
      .expect(201);
    await s.owner
      .post(issues(s.org.id, `/${a.id}/assign`), { assigneeId: s.employee.membershipId })
      .expect(200);
  });

  it('sets a reviewer who can approve work', async () => {
    const s = await setup();
    const p = await makeProject(s);
    const a = await makeIssue(s, p.id);
    const ok = await s.owner
      .patch(issues(s.org.id, `/${a.id}`), { reviewerId: s.manager.membershipId })
      .expect(200);
    expect(ok.body.data.issue.reviewer.name).toBe('Mia Manager');
    const bad = await s.owner.patch(issues(s.org.id, `/${a.id}`), {
      reviewerId: s.viewer.membershipId,
    });
    expect(bad.status).toBe(422);
  });
});

describe('subtasks', () => {
  it('creates a subtask in the parent’s project and counts it on the parent', async () => {
    const s = await setup();
    const p = await makeProject(s, 'WEB');
    const parent = await makeIssue(s, p.id, 'Parent work');
    const res = await s.employee.client
      .post(issues(s.org.id), { parentId: parent.id, title: 'A small step' })
      .expect(201);
    expect(res.body.data.issue).toMatchObject({
      key: 'WEB-2',
      parentId: parent.id,
      project: { key: 'WEB' },
    });
    const detail = (await s.owner.get(issues(s.org.id, `/${parent.id}`)).expect(200)).body.data
      .issue;
    expect(detail.subtaskCount).toBe(1);
    expect(detail.subtasks.map((x: { key: string }) => x.key)).toEqual(['WEB-2']);
    expect(res.body.data.issue.parent).toMatchObject({ key: 'WEB-1' });
  });

  it('allows three levels, refuses a fourth, and refuses a mismatched project', async () => {
    const s = await setup();
    const p = await makeProject(s, 'WEB');
    const q = await makeProject(s, 'API');
    const parent = await makeIssue(s, p.id);
    const child = (
      await s.owner.post(issues(s.org.id), { parentId: parent.id, title: 'Child' }).expect(201)
    ).body.data.issue;
    // v2: epic > story or task > subtask, so a grandchild is the third and last level.
    const grandchild = await s.owner
      .post(issues(s.org.id), { parentId: child.id, title: 'Grandchild' })
      .expect(201);
    const deep = await s.owner.post(issues(s.org.id), {
      parentId: grandchild.body.data.issue.id,
      title: 'Great-grandchild',
    });
    expect(deep.status).toBe(422);
    expect(deep.body.code).toBe('HIERARCHY_TOO_DEEP');
    const wrong = await s.owner.post(issues(s.org.id), {
      parentId: parent.id,
      projectId: q.id,
      title: 'Elsewhere',
    });
    expect(wrong.status).toBe(422);
  });
});

describe('links', () => {
  it('links two issues and shows each side from its own point of view', async () => {
    const s = await setup();
    const p = await makeProject(s, 'WEB');
    const a = await makeIssue(s, p.id, 'Design the form');
    const b = await makeIssue(s, p.id, 'Build the form');
    await s.owner
      .post(issues(s.org.id, `/${a.key}/links`), { issue: b.key, type: 'blocks' })
      .expect(201);

    const fromA = (await s.owner.get(issues(s.org.id, `/${a.key}`))).body.data.issue.links;
    const fromB = (await s.owner.get(issues(s.org.id, `/${b.key}`))).body.data.issue.links;
    expect(fromA).toMatchObject([{ type: 'blocks', issue: { key: 'WEB-2' } }]);
    expect(fromB).toMatchObject([{ type: 'blocked_by', issue: { key: 'WEB-1' } }]);

    await s.owner
      .post(issues(s.org.id, `/${b.key}/links`), { issue: a.key, type: 'relates' })
      .expect(201);
    const both = (await s.owner.get(issues(s.org.id, `/${a.key}`))).body.data.issue.links;
    expect(both.map((l: { type: string }) => l.type).sort()).toEqual(['blocks', 'relates']);
  });

  it('refuses a link to itself, a duplicate, the same relation backwards, and a loop', async () => {
    const s = await setup();
    const p = await makeProject(s, 'WEB');
    const a = await makeIssue(s, p.id, 'Issue A');
    const b = await makeIssue(s, p.id, 'Issue B');
    const c = await makeIssue(s, p.id, 'Issue C');
    const link = (from: { key: string }, to: { key: string }, type: string) =>
      s.owner.post(issues(s.org.id, `/${from.key}/links`), { issue: to.key, type });

    expect((await link(a, a, 'blocks')).status).toBe(422);
    expect((await link(a, b, 'blocks')).status).toBe(201);
    expect((await link(a, b, 'blocks')).status).toBe(409);
    expect((await link(b, a, 'blocked_by')).status).toBe(409);
    expect((await link(b, a, 'blocks')).status).toBe(409);
    expect((await link(b, c, 'blocks')).status).toBe(201);
    const loop = await link(c, a, 'blocks');
    expect(loop.status).toBe(409);
    expect(loop.body.code).toBe('LINK_CYCLE');
    expect((await link(a, b, 'relates')).status).toBe(201);
    expect((await link(b, a, 'relates')).status).toBe(409);
  });

  it('removes a link from either end', async () => {
    const s = await setup();
    const p = await makeProject(s, 'WEB');
    const a = await makeIssue(s, p.id, 'Issue A');
    const b = await makeIssue(s, p.id, 'Issue B');
    const made = await s.owner
      .post(issues(s.org.id, `/${a.key}/links`), { issue: b.key, type: 'blocks' })
      .expect(201);
    const linkId = made.body.data.issue.links[0].id;
    const res = await s.owner.delete(issues(s.org.id, `/${b.key}/links/${linkId}`)).expect(200);
    expect(res.body.data.issue.links).toEqual([]);
    expect((await s.owner.delete(issues(s.org.id, `/${b.key}/links/${linkId}`))).status).toBe(404);
  });

  it('hides a link to an issue in a private project from people who cannot see it', async () => {
    const s = await setup();
    const open = await makeProject(s, 'OPN');
    const secret = await makeProject(s, 'SEC', { visibility: 'private' });
    const a = await makeIssue(s, open.id, 'Public work');
    const b = await makeIssue(s, secret.id, 'Secret work');
    await s.owner
      .post(issues(s.org.id, `/${a.key}/links`), { issue: b.key, type: 'blocks' })
      .expect(201);

    const ownerView = (await s.owner.get(issues(s.org.id, `/${a.key}`))).body.data.issue;
    expect(ownerView.links).toHaveLength(1);
    const empView = (await s.employee.client.get(issues(s.org.id, `/${a.key}`))).body.data.issue;
    expect(empView.links).toEqual([]);

    const tryLink = await s.employee.client.post(issues(s.org.id, `/${a.key}/links`), {
      issue: b.key,
      type: 'relates',
    });
    expect(tryLink.status).toBe(422);
  });
});

describe('deleting issues', () => {
  it('lets the reporter, the project’s owner and admins delete; others get 403', async () => {
    const s = await setup();
    const p = await makeProject(s);
    const mine = (
      await s.employee.client.post(issues(s.org.id), { projectId: p.id, title: 'Mine' }).expect(201)
    ).body.data.issue;
    const notMine = await makeIssue(s, p.id, 'Not theirs');

    expect((await s.employee2.client.delete(issues(s.org.id, `/${mine.id}`))).status).toBe(403);
    expect((await s.employee.client.delete(issues(s.org.id, `/${notMine.id}`))).status).toBe(403);
    expect((await s.employee.client.delete(issues(s.org.id, `/${mine.id}`))).status).toBe(200);
    expect((await s.admin.client.delete(issues(s.org.id, `/${notMine.id}`))).status).toBe(200);
    expect(await activityActions(s.org.id)).toContain('issue.deleted');
  });

  it('hides a deleted issue and its subtasks everywhere but keeps the rows', async () => {
    const s = await setup();
    const p = await makeProject(s, 'WEB');
    const parent = await makeIssue(s, p.id, 'Parent');
    await s.owner.post(issues(s.org.id), { parentId: parent.id, title: 'Child' }).expect(201);
    await s.owner.delete(issues(s.org.id, `/${parent.id}`)).expect(200);

    expect((await s.owner.get(issues(s.org.id, '/WEB-1'))).status).toBe(404);
    expect((await s.owner.get(issues(s.org.id, '/WEB-2'))).status).toBe(404);
    const list = await s.owner.get(issues(s.org.id)).expect(200);
    expect(list.body.data.total).toBe(0);
    expect(await prisma.issue.count({ where: { organizationId: s.org.id } })).toBe(2);
  });
});

describe('listing issues', () => {
  it('filters by assignee, status, priority, label and text, and pages', async () => {
    const s = await setup();
    const p = await makeProject(s, 'WEB');
    const m = await meta(s);
    const label = (await s.owner.post(`${base(s.org.id)}/labels`, { name: 'frontend' })).body.data
      .label;
    const a = await makeIssue(s, p.id, 'Alpha login', {
      priority: 'urgent',
      labelIds: [label.id],
      statusId: m.statuses.find((x) => x.category === 'todo')!.id,
    });
    await makeIssue(s, p.id, 'Beta signup', { priority: 'low' });
    await s.owner
      .post(issues(s.org.id, `/${a.id}/assign`), { assigneeId: s.employee.membershipId })
      .expect(200);

    const get = async (qs: string, who = s.owner) =>
      (await who.get(`${issues(s.org.id)}${qs}`).expect(200)).body.data as {
        items: { key: string }[];
        total: number;
      };
    expect((await get('?assignee=me', s.employee.client)).items.map((i) => i.key)).toEqual([
      'WEB-1',
    ]);
    expect((await get('?assignee=none')).items.map((i) => i.key)).toEqual(['WEB-2']);
    expect((await get('?priority=low')).items.map((i) => i.key)).toEqual(['WEB-2']);
    expect((await get(`?labelId=${label.id}`)).items.map((i) => i.key)).toEqual(['WEB-1']);
    expect((await get('?category=todo')).items.map((i) => i.key)).toEqual(['WEB-1']);
    expect((await get('?q=signup')).items.map((i) => i.key)).toEqual(['WEB-2']);
    expect((await get('?q=web-1')).items.map((i) => i.key)).toEqual(['WEB-1']);
    expect((await get('?sort=key&order=asc&pageSize=1&page=2')).items.map((i) => i.key)).toEqual([
      'WEB-2',
    ]);
    expect((await get('?sort=priority&order=desc')).items.map((i) => i.key)).toEqual([
      'WEB-1',
      'WEB-2',
    ]);
  });

  it('separates open from closed by status category, and flags overdue ones', async () => {
    const s = await setup();
    const p = await makeProject(s, 'WEB');
    const late = await makeIssue(s, p.id, 'Late work', { dueDate: '2020-01-01' });
    await makeIssue(s, p.id, 'Future work', { dueDate: '2999-01-01' });
    const done = await makeIssue(s, p.id, 'Finished late', { dueDate: '2020-01-01' });
    // Phase 6 adds the transition; here the status is set directly to prove "done" is not overdue.
    const doneStatus = await prisma.issueStatus.findFirstOrThrow({
      where: { organizationId: s.org.id, category: 'done' },
    });
    await prisma.issue.update({ where: { id: done.id }, data: { statusId: doneStatus.id } });

    const overdue = (await s.owner.get(`${issues(s.org.id)}?overdue=1`).expect(200)).body.data;
    expect(overdue.items.map((i: { key: string }) => i.key)).toEqual([late.key]);
    expect(overdue.items[0].overdue).toBe(true);
    const open = (await s.owner.get(`${issues(s.org.id)}?state=open`).expect(200)).body.data;
    expect(open.total).toBe(2);
    const closed = (await s.owner.get(`${issues(s.org.id)}?state=closed`).expect(200)).body.data;
    expect(closed.items.map((i: { key: string }) => i.key)).toEqual([done.key]);
    expect(closed.items[0].overdue).toBe(false);
  });

  it('hides top-level only when asked, and keeps archived projects out unless chosen', async () => {
    const s = await setup();
    const p = await makeProject(s, 'WEB');
    const old = await makeProject(s, 'OLD');
    const parent = await makeIssue(s, p.id, 'Parent');
    await s.owner.post(issues(s.org.id), { parentId: parent.id, title: 'Child' }).expect(201);
    await makeIssue(s, old.id, 'Legacy');
    await s.owner.post(`${base(s.org.id)}/projects/${old.id}/archive`).expect(200);

    const all = (await s.owner.get(issues(s.org.id)).expect(200)).body.data;
    expect(all.total).toBe(2);
    const top = (await s.owner.get(`${issues(s.org.id)}?topLevel=1`).expect(200)).body.data;
    expect(top.items.map((i: { key: string }) => i.key)).toEqual(['WEB-1']);
    const inOld = (await s.owner.get(`${issues(s.org.id)}?projectId=${old.id}`).expect(200)).body
      .data;
    expect(inOld.items.map((i: { key: string }) => i.key)).toEqual(['OLD-1']);
  });
});

describe('private projects', () => {
  it('keeps their issues out of lists, lookups, counts and writes for non-members', async () => {
    const s = await setup();
    const open = await makeProject(s, 'OPN');
    const secret = await makeProject(s, 'SEC', { visibility: 'private' });
    await makeIssue(s, open.id, 'Public work');
    const hidden = await makeIssue(s, secret.id, 'Secret work');

    const list = (await s.employee.client.get(issues(s.org.id)).expect(200)).body.data;
    expect(list.items.map((i: { key: string }) => i.key)).toEqual(['OPN-1']);
    for (const ref of [hidden.id, hidden.key]) {
      expect((await s.employee.client.get(issues(s.org.id, `/${ref}`))).status).toBe(404);
    }
    expect(
      (await s.employee.client.patch(issues(s.org.id, `/${hidden.id}`), { priority: 'low' }))
        .status,
    ).toBe(404);
    expect((await s.employee.client.delete(issues(s.org.id, `/${hidden.id}`))).status).toBe(404);
    expect(
      (
        await s.employee.client.post(issues(s.org.id, `/${hidden.id}/assign`), {
          assigneeId: s.employee.membershipId,
        })
      ).status,
    ).toBe(404);
    const counts = (await s.employee.client.get(`${base(s.org.id)}/projects`).expect(200)).body
      .data;
    expect(counts.items.map((p: { key: string }) => p.key)).toEqual(['OPN']);

    // Adding the person to the project makes it appear, and removing them hides it again.
    await s.owner
      .post(`${base(s.org.id)}/projects/${secret.id}/members`, {
        memberId: s.employee.membershipId,
      })
      .expect(201);
    expect((await s.employee.client.get(issues(s.org.id, `/${hidden.key}`))).status).toBe(200);
    await s.owner
      .delete(`${base(s.org.id)}/projects/${secret.id}/members/${s.employee.membershipId}`)
      .expect(200);
    expect((await s.employee.client.get(issues(s.org.id, `/${hidden.key}`))).status).toBe(404);
  });
});

describe('project progress', () => {
  it('counts issues and finished issues on the project', async () => {
    const s = await setup();
    const p = await makeProject(s, 'WEB');
    await makeIssue(s, p.id, 'One');
    const two = await makeIssue(s, p.id, 'Two');
    const doneStatus = await prisma.issueStatus.findFirstOrThrow({
      where: { organizationId: s.org.id, category: 'done' },
    });
    await prisma.issue.update({ where: { id: two.id }, data: { statusId: doneStatus.id } });
    const detail = (await s.owner.get(`${base(s.org.id)}/projects/${p.id}`).expect(200)).body.data
      .project;
    expect(detail).toMatchObject({ issueCount: 2, issuesDone: 1 });
    // The overview counts the viewer's open issues: the finished one does not count.
    const ownerMember = await prisma.organizationMember.findFirstOrThrow({
      where: { organizationId: s.org.id, user: { email: 'owner@example.com' } },
    });
    await prisma.issue.updateMany({
      where: { organizationId: s.org.id },
      data: { assigneeId: ownerMember.id },
    });
    const overview = (await s.owner.get(`${base(s.org.id)}/overview`).expect(200)).body.data
      .overview;
    expect(overview.myOpenIssueCount).toBe(1);
  });
});

describe('labels', () => {
  it('lets owners, admins, managers and team leads manage; others only read', async () => {
    const s = await setup();
    for (const [i, who] of [s.owner, s.admin.client, s.manager.client, s.lead.client].entries()) {
      expect((await who.post(`${base(s.org.id)}/labels`, { name: `label-${i}` })).status).toBe(201);
    }
    for (const who of [s.employee, s.viewer]) {
      expect((await who.client.post(`${base(s.org.id)}/labels`, { name: 'nope' })).status).toBe(
        403,
      );
      expect((await who.client.get(`${base(s.org.id)}/labels`)).status).toBe(200);
    }
  });

  it('refuses duplicate names in any case, renames, recolours and deletes', async () => {
    const s = await setup();
    const made = (await s.owner.post(`${base(s.org.id)}/labels`, { name: 'Bug' }).expect(201)).body
      .data.label;
    const dup = await s.owner.post(`${base(s.org.id)}/labels`, { name: 'bug' });
    expect(dup.status).toBe(409);
    expect(dup.body.code).toBe('LABEL_NAME_TAKEN');
    expect(
      (await s.owner.post(`${base(s.org.id)}/labels`, { name: 'x', color: 'red' })).status,
    ).toBe(422);

    const res = await s.owner
      .patch(`${base(s.org.id)}/labels/${made.id}`, { name: 'Defect', color: '#112233' })
      .expect(200);
    expect(res.body.data.label).toEqual({ id: made.id, name: 'Defect', color: '#112233' });

    const p = await makeProject(s);
    const a = await makeIssue(s, p.id, 'Tagged', { labelIds: [made.id] });
    await s.owner.delete(`${base(s.org.id)}/labels/${made.id}`).expect(200);
    const after = (await s.owner.get(issues(s.org.id, `/${a.id}`)).expect(200)).body.data.issue;
    expect(after.labels).toEqual([]);
    expect(await activityActions(s.org.id)).toEqual(
      expect.arrayContaining(['label.created', 'label.updated', 'label.deleted']),
    );
  });
});
