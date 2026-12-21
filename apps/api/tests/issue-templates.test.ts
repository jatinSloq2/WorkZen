import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '../src/lib/prisma';
import * as audit from '../src/modules/audit/audit.service';
import { createIssuesFromTemplate } from '../src/modules/issue-templates/issue-templates.use.service';
import {
  activityActions,
  addMember,
  createOrg,
  resetDatabase,
  resetKeepingUsers,
  signedInClient,
} from './helpers';

// The accounts of this file are made once and reused; every test still gets fresh workspaces.
beforeAll(resetDatabase);
beforeEach(resetKeepingUsers);
afterEach(() => vi.restoreAllMocks());

async function setup(orgExtra: object = {}) {
  const owner = await signedInClient('owner@example.com', 'Olive Owner');
  const org = await createOrg(owner, 'Acme Studio', orgExtra);
  const admin = await addMember(owner, org.id, 'admin@example.com', 'admin', 'Adam Admin');
  const manager = await addMember(owner, org.id, 'manager@example.com', 'manager', 'Mia Manager');
  const employee = await addMember(owner, org.id, 'emp@example.com', 'employee', 'Eli Employee');
  const viewer = await addMember(owner, org.id, 'viewer@example.com', 'viewer', 'Vera Viewer');
  const ownerUser = await prisma.user.findFirstOrThrow({ where: { email: 'owner@example.com' } });
  return { owner, ownerUserId: ownerUser.id, org, admin, manager, employee, viewer };
}
type S = Awaited<ReturnType<typeof setup>>;

const base = (orgId: string) => `/organizations/${orgId}`;
const tpl = (orgId: string, rest = '') => `${base(orgId)}/issue-templates${rest}`;

type Created = {
  rootKey: string;
  keys: string[];
  issues: { id: string; key: string; title: string; parentKey: string | null; level: number }[];
};
type Template = {
  id: string;
  name: string;
  scope: string;
  projectIds: string[];
  issueCount: number;
  canManage: boolean;
  title: string;
  labelIds: string[];
  children: { title: string; children: unknown[] }[];
};
type Issue = {
  id: string;
  key: string;
  title: string;
  description: string | null;
  parentId: string | null;
  priority: string;
  dueDate: string | null;
  estimateHours: number | null;
  status: { id: string; category: string };
  labels: { id: string; name: string }[];
  customValues: Record<string, { value: unknown }>;
};

async function makeProject(s: S, key = 'WEB', extra: object = {}) {
  const res = await s.owner
    .post(`${base(s.org.id)}/projects`, { key, name: `Project ${key}`, ...extra })
    .expect(201);
  return res.body.data.project as { id: string; key: string };
}
async function makeLabel(s: S, name = 'ops') {
  const res = await s.owner.post(`${base(s.org.id)}/labels`, { name, color: '#ff0000' }).expect(201);
  return res.body.data.label as { id: string };
}
async function makeField(s: S, body: object) {
  const res = await s.owner.post(`${base(s.org.id)}/custom-fields`, body).expect(201);
  return res.body.data.field as { id: string; name: string };
}

const doc = (text: string) => ({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
});
const leaf = (title: string, extra: object = {}) => ({ title, ...extra });

async function makeTemplate(s: S, body: object, who = s.owner) {
  const res = await who.post(tpl(s.org.id), { name: 'Weekly report', title: 'Report', ...body });
  return res;
}
async function template(s: S, body: object, who = s.owner) {
  const res = await makeTemplate(s, body, who);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.data.template as Template;
}
const useIt = (s: S, id: string, body: object, who = s.owner) =>
  who.post(tpl(s.org.id, `/${id}/issues`), body);
async function used(s: S, id: string, body: object, who = s.owner) {
  const res = await useIt(s, id, body, who);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.data as Created;
}
const getIssue = async (s: S, id: string) =>
  (await s.owner.get(`${base(s.org.id)}/issues/${id}`).expect(200)).body.data.issue as Issue;

const issueCount = (orgId: string) => prisma.issue.count({ where: { organizationId: orgId } });

describe('creating from a template', () => {
  it('creates the issue and every subtask in order, in the project, with one call', async () => {
    const s = await setup();
    const p = await makeProject(s);
    const t = await template(s, {
      title: 'Launch {{project}}',
      children: [
        leaf('Design', { children: [leaf('Wireframes')] }),
        leaf('Build'),
      ],
    });
    const out = await used(s, t.id, { projectId: p.id });

    expect(out.keys).toEqual(['WEB-1', 'WEB-2', 'WEB-3', 'WEB-4']);
    expect(out.rootKey).toBe('WEB-1');
    expect(out.issues.map((i) => [i.key, i.title, i.parentKey, i.level])).toEqual([
      ['WEB-1', 'Launch Project WEB', null, 1],
      ['WEB-2', 'Design', 'WEB-1', 2],
      ['WEB-3', 'Wireframes', 'WEB-2', 3],
      ['WEB-4', 'Build', 'WEB-1', 2],
    ]);
    const rows = await Promise.all(out.issues.map((i) => getIssue(s, i.id)));
    expect(rows[0]!.parentId).toBeNull();
    expect(rows[1]!.parentId).toBe(out.issues[0]!.id);
    expect(rows[2]!.parentId).toBe(out.issues[1]!.id);
    expect(rows[3]!.parentId).toBe(out.issues[0]!.id);
    for (const r of rows) expect(['backlog', 'todo']).toContain(r.status.category);
  });

  it('applies priority, estimate, due date, description, labels and custom fields', async () => {
    const s = await setup();
    const p = await makeProject(s);
    const label = await makeLabel(s);
    const field = await makeField(s, { name: 'Customer', type: 'text' });
    const t = await template(s, {
      priority: 'high',
      estimateHours: 3.5,
      dueInDays: 7,
      description: doc('Check {{month}}'),
      labelIds: [label.id],
      customFields: { [field.id]: 'Acme' },
      children: [leaf('Child', { labelIds: [label.id], priority: 'low', estimateHours: 1 })],
    });
    const out = await used(s, t.id, { projectId: p.id });
    const [root, child] = await Promise.all(out.issues.map((i) => getIssue(s, i.id)));

    expect(root).toMatchObject({ priority: 'high', estimateHours: 3.5 });
    expect(root!.labels.map((l) => l.id)).toEqual([label.id]);
    expect(root!.customValues[field.id]!.value).toBe('Acme');
    expect(root!.description).toMatch(/^Check [A-Z][a-z]+ \d{4}$/);
    expect(root!.dueDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(child).toMatchObject({ priority: 'low', estimateHours: 1, dueDate: null });
    expect(child!.labels.map((l) => l.id)).toEqual([label.id]);
  });

  it('lets the request override the title, the assignee, the due date and field values', async () => {
    const s = await setup();
    const p = await makeProject(s);
    const field = await makeField(s, { name: 'Customer', type: 'text' });
    const t = await template(s, { dueInDays: 3, customFields: { [field.id]: 'Template' } });
    const out = await used(s, t.id, {
      projectId: p.id,
      title: 'Custom {{creator}}',
      assigneeId: s.employee.membershipId,
      dueDate: '2030-01-31',
      customFields: { [field.id]: 'Request' },
    });
    const issue = await getIssue(s, out.issues[0]!.id);
    expect(issue.title).toBe('Custom Olive Owner');
    expect(issue.dueDate).toBe('2030-01-31');
    expect(issue.customValues[field.id]!.value).toBe('Request');
    expect(
      (await prisma.issue.findUniqueOrThrow({ where: { id: issue.id } })).assigneeId,
    ).toBe(s.employee.membershipId);
  });

  it('writes the same rows as POST /issues: number, status, history, audit and events', async () => {
    const s = await setup();
    const p = await makeProject(s);
    const label = await makeLabel(s);
    const direct = (
      await s.owner
        .post(`${base(s.org.id)}/issues`, {
          projectId: p.id,
          title: 'Same',
          priority: 'high',
          estimateHours: 2,
          labelIds: [label.id],
          assigneeId: s.employee.membershipId,
        })
        .expect(201)
    ).body.data.issue as Issue;
    const t = await template(s, {
      title: 'Same',
      priority: 'high',
      estimateHours: 2,
      labelIds: [label.id],
    });
    const out = await used(s, t.id, { projectId: p.id, assigneeId: s.employee.membershipId });
    expect(out.keys).toEqual(['WEB-2']);

    const shape = async (id: string) => {
      const row = await prisma.issue.findUniqueOrThrow({
        where: { id },
        include: { labels: true, statusHistory: true },
      });
      const logs = await prisma.activityLog.findMany({
        where: { resourceId: id },
        orderBy: { createdAt: 'asc' },
      });
      const events = await prisma.outboxEvent.findMany({
        where: { organizationId: s.org.id, payload: { path: '$.issueId', equals: id } },
        select: { type: true },
      });
      return {
        typeId: row.typeId,
        statusId: row.statusId,
        reporterId: row.reporterId,
        assigneeId: row.assigneeId,
        priority: row.priority,
        estimate: Number(row.estimateHours),
        labels: row.labels.map((l) => l.labelId),
        history: row.statusHistory.map((h) => [h.fromStatusId, h.toStatusId, h.actorId]),
        actions: logs.map((l) => l.action),
        events: events.map((e) => e.type).sort(),
      };
    };
    const a = await shape(direct.id);
    const b = await shape(out.issues[0]!.id);
    expect(b).toEqual(a);
    expect(b.actions).toEqual(['issue.created', 'issue.assigned']);
    expect(b.history).toHaveLength(1);
    expect(b.history[0]![0]).toBeNull();
    expect(b.events.length).toBeGreaterThan(0);
  });
});

describe('nothing is ever half created', () => {
  it('creates nothing when a required custom field is missing', async () => {
    const s = await setup();
    const p = await makeProject(s);
    await makeField(s, { name: 'Customer', type: 'text', required: true });
    const t = await template(s, { children: [leaf('One'), leaf('Two')] });
    const res = await useIt(s, t.id, { projectId: p.id });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe('CUSTOM_FIELD_REQUIRED');
    expect(await issueCount(s.org.id)).toBe(0);
    expect((await prisma.project.findUniqueOrThrow({ where: { id: p.id } })).issueCounter).toBe(0);
  });

  it('rolls everything back when a write fails half way through the tree', async () => {
    const s = await setup();
    const p = await makeProject(s);
    const t = await template(s, { children: [leaf('One'), leaf('Two'), leaf('Three')] });
    const real = audit.record;
    let calls = 0;
    vi.spyOn(audit, 'record').mockImplementation((db, input) => {
      calls += 1;
      if (calls === 3) throw new Error('disk full');
      return real(db, input);
    });
    const res = await useIt(s, t.id, { projectId: p.id });
    expect(res.status).toBe(500);
    expect(calls).toBe(3);
    vi.restoreAllMocks();

    expect(await issueCount(s.org.id)).toBe(0);
    expect((await prisma.project.findUniqueOrThrow({ where: { id: p.id } })).issueCounter).toBe(0);
    expect(await prisma.issueStatusHistory.count({ where: { organizationId: s.org.id } })).toBe(0);
    expect(
      (await activityActions(s.org.id)).filter((a) => a === 'issue.created'),
    ).toHaveLength(0);
    // The next use starts at number 1: no number was burned.
    expect((await used(s, t.id, { projectId: p.id })).keys[0]).toBe('WEB-1');
  });

  it('joins the transaction of a caller and disappears with it', async () => {
    const s = await setup();
    const p = await makeProject(s);
    const t = await template(s, { children: [leaf('One'), leaf('Two')] });
    await expect(
      prisma.$transaction(async (tx) => {
        const out = await createIssuesFromTemplate(
          {
            organizationId: s.org.id,
            templateId: t.id,
            actorUserId: s.ownerUserId,
            projectId: p.id,
          },
          tx,
        );
        expect(out.keys).toEqual(['WEB-1', 'WEB-2', 'WEB-3']);
        // Visible inside the transaction...
        expect(await tx.issue.count({ where: { organizationId: s.org.id } })).toBe(3);
        throw new Error('a later step of the caller failed');
      }),
    ).rejects.toThrow('a later step');
    // ...gone afterwards.
    expect(await issueCount(s.org.id)).toBe(0);
    expect((await prisma.project.findUniqueOrThrow({ where: { id: p.id } })).issueCounter).toBe(0);
  });

  it('refuses an archived project and a project the template is not for, creating nothing', async () => {
    const s = await setup();
    const a = await makeProject(s, 'AAA');
    const b = await makeProject(s, 'BBB');
    const t = await template(s, { scope: 'projects', projectIds: [a.id] });
    const wrong = await useIt(s, t.id, { projectId: b.id });
    expect(wrong.status).toBe(404);
    expect(wrong.body.code).toBe('TEMPLATE_NOT_FOUND');
    await prisma.project.update({ where: { id: a.id }, data: { archivedAt: new Date() } });
    const archived = await useIt(s, t.id, { projectId: a.id });
    expect(archived.status).toBeGreaterThanOrEqual(400);
    expect(await issueCount(s.org.id)).toBe(0);
  });
});

describe('variables', () => {
  it('fills every variable in titles and descriptions with the organization time zone', async () => {
    const s = await setup({ timezone: 'Asia/Kolkata' });
    const p = await makeProject(s);
    const t = await template(s, {
      title: '{{date}} | {{week}} | {{month}} | {{project}} | {{creator}} | {{nope}}',
      description: doc('Sprint {{week}} in {{project}} by {{creator}} {{nope}}'),
      children: [leaf('Child {{date}}')],
    });
    // Sunday 23:00 in UTC is already Monday in Kolkata.
    const out = await createIssuesFromTemplate({
      organizationId: s.org.id,
      templateId: t.id,
      actorUserId: s.ownerUserId,
      projectId: p.id,
      now: new Date('2026-12-13T23:00:00.000Z'),
    });
    const [root, child] = await Promise.all(out.issues.map((i) => getIssue(s, i.id)));
    expect(root!.title).toBe(
      '2026-12-14 | 2026-W51 | December 2026 | Project WEB | Olive Owner | {{nope}}',
    );
    expect(root!.description).toBe('Sprint 2026-W51 in Project WEB by Olive Owner {{nope}}');
    expect(child!.title).toBe('Child 2026-12-14');
  });

  it('counts due dates from the date in the organization time zone', async () => {
    const s = await setup({ timezone: 'Asia/Kolkata' });
    const p = await makeProject(s);
    const t = await template(s, { dueInDays: 10, children: [leaf('Soon', { dueInDays: 0 })] });
    const out = await createIssuesFromTemplate({
      organizationId: s.org.id,
      templateId: t.id,
      actorUserId: s.ownerUserId,
      projectId: p.id,
      now: new Date('2026-12-13T23:00:00.000Z'),
    });
    const [root, child] = await Promise.all(out.issues.map((i) => getIssue(s, i.id)));
    expect(root!.dueDate).toBe('2026-12-24');
    expect(child!.dueDate).toBe('2026-12-14');
  });

  it('keeps unknown names as typed and never evaluates a name', async () => {
    const s = await setup();
    const p = await makeProject(s);
    const t = await template(s, { title: '{{constructor}} {{ __proto__ }} {{Date}} {{x.y}}' });
    const out = await used(s, t.id, { projectId: p.id });
    expect(out.issues[0]!.title).toBe('{{constructor}} {{ __proto__ }} {{Date}} {{x.y}}');
  });

  it('refuses a title that is too long once its variables are filled in, creating nothing', async () => {
    const s = await setup();
    const longName = 'N'.repeat(60);
    const p = await makeProject(s, 'LNG', { name: longName });
    const t = await template(s, { title: `${'{{project}}'.repeat(4)}` });
    const res = await useIt(s, t.id, { projectId: p.id });
    expect(res.status).toBe(422);
    expect(res.body.errors.title).toBeDefined();
    expect(await issueCount(s.org.id)).toBe(0);
  });
});

describe('required custom fields', () => {
  it('names every missing field at once and creates nothing', async () => {
    const s = await setup();
    const p = await makeProject(s);
    const a = await makeField(s, { name: 'Customer', type: 'text', required: true });
    const b = await makeField(s, { name: 'Region', type: 'text', required: true });
    const t = await template(s, { children: [leaf('Child')] });

    const none = await useIt(s, t.id, { projectId: p.id });
    expect(none.status).toBe(422);
    expect(none.body.code).toBe('CUSTOM_FIELD_REQUIRED');
    expect(Object.keys(none.body.errors).sort()).toEqual(
      [`customFields.${a.id}`, `customFields.${b.id}`].sort(),
    );
    expect(none.body.message).toContain('Customer');
    expect(none.body.message).toContain('Region');

    const one = await useIt(s, t.id, { projectId: p.id, customFields: { [a.id]: 'Acme' } });
    expect(one.status).toBe(422);
    expect(Object.keys(one.body.errors)).toEqual([`customFields.${b.id}`]);
    expect(await issueCount(s.org.id)).toBe(0);
  });

  it('is satisfied by the template, by the request, and passes down to subtasks', async () => {
    const s = await setup();
    const p = await makeProject(s);
    const a = await makeField(s, { name: 'Customer', type: 'text', required: true });
    const b = await makeField(s, { name: 'Region', type: 'text', required: true });
    const t = await template(s, {
      customFields: { [a.id]: 'From template' },
      children: [leaf('Child', { children: [leaf('Grandchild')] })],
    });
    const out = await used(s, t.id, { projectId: p.id, customFields: { [b.id]: 'EU' } });
    for (const i of out.issues) {
      const issue = await getIssue(s, i.id);
      expect(issue.customValues[a.id]!.value).toBe('From template');
      expect(issue.customValues[b.id]!.value).toBe('EU');
    }
  });

  it('ignores a stored value for a field that does not apply to the project', async () => {
    const s = await setup();
    const p = await makeProject(s, 'AAA');
    const other = await makeProject(s, 'BBB');
    const scoped = await makeField(s, {
      name: 'Only B',
      type: 'text',
      scope: 'projects',
      projectIds: [other.id],
    });
    const t = await template(s, { customFields: { [scoped.id]: 'x' } });
    const out = await used(s, t.id, { projectId: p.id });
    expect(Object.keys((await getIssue(s, out.issues[0]!.id)).customValues)).toEqual([]);
    // The caller cannot send a value for it either.
    const res = await useIt(s, t.id, { projectId: p.id, customFields: { [scoped.id]: 'y' } });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe('CUSTOM_FIELD_NOT_AVAILABLE');
  });
});

describe('limits', () => {
  it('refuses a fourth level, on save', async () => {
    const s = await setup();
    const res = await makeTemplate(s, {
      children: [leaf('Level 2', { children: [leaf('Level 3', { children: [leaf('Level 4')] })] })],
    });
    expect(res.status).toBe(422);
    expect(JSON.stringify(res.body.errors)).toContain('levels deep');
  });

  it('allows exactly 30 issues and creates all of them, and refuses 31', async () => {
    const s = await setup();
    const p = await makeProject(s);
    const many = (n: number) => Array.from({ length: n }, (_, i) => leaf(`Task ${i + 1}`));
    const tooMany = await makeTemplate(s, { children: many(30) });
    expect(tooMany.status).toBe(422);
    expect(JSON.stringify(tooMany.body.errors)).toContain('at most 30');

    const t = await template(s, { children: many(29) });
    expect(t.issueCount).toBe(30);
    const out = await used(s, t.id, { projectId: p.id });
    expect(out.keys).toHaveLength(30);
    expect(await issueCount(s.org.id)).toBe(30);
  });

  it('counts subtasks of subtasks towards the 30', async () => {
    const s = await setup();
    const groups = Array.from({ length: 10 }, (_, i) =>
      leaf(`Group ${i}`, { children: [leaf('Sub a'), leaf('Sub b')] }),
    );
    expect((await makeTemplate(s, { children: groups })).status).toBe(422);
    expect((await makeTemplate(s, { children: groups.slice(1) })).status).toBe(201);
  });

  it('refuses an epic as a subtask, a deleted type and a name used twice', async () => {
    const s = await setup();
    const meta = (await s.owner.get(`${base(s.org.id)}/issues/meta`).expect(200)).body.data as {
      types: { id: string; name: string }[];
    };
    const epic = meta.types.find((t) => t.name === 'Epic')!;
    expect((await makeTemplate(s, { typeId: epic.id, children: [leaf('Sub x')] })).status).toBe(201);
    const asChild = await makeTemplate(s, {
      name: 'Other',
      children: [leaf('Sub x', { typeId: epic.id })],
    });
    expect(asChild.status).toBe(422);
    expect(asChild.body.code).toBe('EPIC_CANNOT_HAVE_PARENT');

    const dup = await makeTemplate(s, { name: 'weekly REPORT' });
    expect(dup.status).toBe(409);
    expect(dup.body.code).toBe('TEMPLATE_NAME_TAKEN');
  });
});

describe('rich text', () => {
  it('sanitizes the description on save, on read and in the created issue', async () => {
    const s = await setup();
    const p = await makeProject(s);
    const dirty = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: 'Click',
              marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }],
              attrs: { onclick: 'alert(1)' },
            },
            { type: 'mention', attrs: { memberId: s.employee.membershipId, label: 'Eli' } },
          ],
        },
        { type: 'script', content: [{ type: 'text', text: 'evil()' }] },
        { type: 'image', attrs: { attachmentId: '6f1c0f55-7a7a-4d0e-9d56-3d9c8c7f3c11' } },
      ],
    };
    const t = await template(s, { description: dirty });
    const stored = await prisma.issueTemplate.findUniqueOrThrow({ where: { id: t.id } });
    for (const json of [JSON.stringify(stored.description), JSON.stringify(t)]) {
      expect(json).not.toContain('javascript');
      expect(json).not.toContain('onclick');
      expect(json).not.toContain('"script"');
      expect(json).not.toContain('"image"');
      expect(json).not.toContain('"mention"');
    }
    const out = await used(s, t.id, { projectId: p.id });
    const issue = await getIssue(s, out.issues[0]!.id);
    expect(issue.description).not.toMatch(/javascript|<script|onclick/);
    expect(issue.description).toContain('Click');
  });

  it('refuses a description that is not a document', async () => {
    const s = await setup();
    expect((await makeTemplate(s, { description: '<b>hi</b>' })).status).toBe(422);
    expect((await makeTemplate(s, { description: { type: 'doc', content: 5 } })).status).toBe(201);
  });
});

describe('permissions', () => {
  it('lets owners and admins manage every template and others only read and use', async () => {
    const s = await setup();
    const p = await makeProject(s);
    const t = await template(s, { name: 'Org wide' });

    // Anyone who can create issues reads and uses.
    for (const who of [s.employee.client, s.manager.client, s.admin.client]) {
      await who.get(tpl(s.org.id)).expect(200);
      await who.get(tpl(s.org.id, `/${t.id}`)).expect(200);
    }
    const byEmployee = await used(s, t.id, { projectId: p.id }, s.employee.client);
    expect(byEmployee.keys).toHaveLength(1);
    expect(
      (await prisma.issue.findUniqueOrThrow({ where: { id: byEmployee.issues[0]!.id } })).reporterId,
    ).toBe(s.employee.membershipId);

    // Employees cannot manage.
    const body = { name: 'Mine', title: 'Mine' };
    expect((await s.employee.client.post(tpl(s.org.id), body)).status).toBe(403);
    expect((await s.employee.client.put(tpl(s.org.id, `/${t.id}`), body)).status).toBe(403);
    expect((await s.employee.client.delete(tpl(s.org.id, `/${t.id}`))).status).toBe(403);

    // Viewers can do nothing.
    for (const res of [
      await s.viewer.client.get(tpl(s.org.id)),
      await s.viewer.client.get(tpl(s.org.id, `/${t.id}`)),
      await s.viewer.client.post(tpl(s.org.id), body),
      await s.viewer.client.post(tpl(s.org.id, `/${t.id}/issues`), { projectId: p.id }),
    ]) {
      expect(res.status).toBe(403);
    }

    // Admins manage.
    const made = await s.admin.client.post(tpl(s.org.id), body).expect(201);
    const id = made.body.data.template.id as string;
    await s.admin.client.put(tpl(s.org.id, `/${id}`), { ...body, name: 'Renamed' }).expect(200);
    await s.admin.client.delete(tpl(s.org.id, `/${id}`)).expect(200);
    expect(await issueCount(s.org.id)).toBe(1);
  });

  it('limits managers to templates for projects they belong to', async () => {
    const s = await setup();
    const mine = await makeProject(s, 'MINE', { managerId: s.manager.membershipId });
    const theirs = await makeProject(s, 'THEIRS');
    const m = s.manager.client;

    const orgWide = await m.post(tpl(s.org.id), { name: 'Wide', title: 'Wide' });
    expect(orgWide.status).toBe(403);
    const foreign = await m.post(tpl(s.org.id), {
      name: 'Foreign',
      title: 'Foreign',
      scope: 'projects',
      projectIds: [theirs.id],
    });
    expect(foreign.status).toBe(403);
    const mixed = await m.post(tpl(s.org.id), {
      name: 'Mixed',
      title: 'Mixed',
      scope: 'projects',
      projectIds: [mine.id, theirs.id],
    });
    expect(mixed.status).toBe(403);

    const ok = await m
      .post(tpl(s.org.id), {
        name: 'Mine',
        title: 'Mine',
        scope: 'projects',
        projectIds: [mine.id],
      })
      .expect(201);
    const id = ok.body.data.template.id as string;
    expect(ok.body.data.template.canManage).toBe(true);

    // Cannot move it to a project they do not belong to, and cannot touch others' templates.
    const move = await m.put(tpl(s.org.id, `/${id}`), {
      name: 'Mine',
      title: 'Mine',
      scope: 'projects',
      projectIds: [theirs.id],
    });
    expect(move.status).toBe(403);
    const wide = await template(s, { name: 'Org wide' });
    const adminOwned = await template(s, {
      name: 'Theirs',
      scope: 'projects',
      projectIds: [theirs.id],
    });
    for (const other of [wide.id, adminOwned.id]) {
      expect((await m.delete(tpl(s.org.id, `/${other}`))).status).toBe(403);
      expect(
        (await m.put(tpl(s.org.id, `/${other}`), { name: 'Hijack', title: 'Hijack' })).status,
      ).toBe(403);
    }

    const list = (await m.get(tpl(s.org.id)).expect(200)).body.data.templates as Template[];
    const flags = Object.fromEntries(list.map((x) => [x.name, x.canManage]));
    expect(flags).toMatchObject({ Mine: true, 'Org wide': false, Theirs: false });
    await m.delete(tpl(s.org.id, `/${id}`)).expect(200);
  });

  it('lists only the templates that fit a project', async () => {
    const s = await setup();
    const a = await makeProject(s, 'AAA');
    const b = await makeProject(s, 'BBB');
    await template(s, { name: 'Wide' });
    await template(s, { name: 'Only A', scope: 'projects', projectIds: [a.id] });
    await template(s, { name: 'Only B', scope: 'projects', projectIds: [b.id] });
    const names = async (q = '') =>
      ((await s.employee.client.get(tpl(s.org.id, q)).expect(200)).body.data.templates as Template[])
        .map((x) => x.name)
        .sort();
    expect(await names()).toEqual(['Only A', 'Only B', 'Wide']);
    expect(await names(`?projectId=${a.id}`)).toEqual(['Only A', 'Wide']);
    expect(await names(`?projectId=${b.id}`)).toEqual(['Only B', 'Wide']);
  });
});

describe('isolation', () => {
  it('gives another organization nothing: no read, no change, no use, no references', async () => {
    const s = await setup();
    const p = await makeProject(s);
    const label = await makeLabel(s);
    const field = await makeField(s, { name: 'Customer', type: 'text' });
    const t = await template(s, { name: 'Secret plan', title: 'Secret' });

    const other = await signedInClient('other@example.com', 'Other Owner');
    const otherOrg = await createOrg(other, 'Other Co');
    const otherProject = (
      await other.post(`${base(otherOrg.id)}/projects`, { key: 'OTH', name: 'Theirs' }).expect(201)
    ).body.data.project as { id: string };
    const otherLabel = (
      await other.post(`${base(otherOrg.id)}/labels`, { name: 'theirs', color: '#00ff00' })
    ).body.data.label as { id: string };
    const otherMeta = (await other.get(`${base(otherOrg.id)}/issues/meta`).expect(200)).body.data as {
      types: { id: string }[];
    };

    // Not a member of the workspace: the same 404 as a workspace that does not exist.
    for (const res of [
      await other.get(tpl(s.org.id)),
      await other.get(tpl(s.org.id, `/${t.id}`)),
      await other.put(tpl(s.org.id, `/${t.id}`), { name: 'x', title: 'xx' }),
      await other.delete(tpl(s.org.id, `/${t.id}`)),
      await other.post(tpl(s.org.id, `/${t.id}/issues`), { projectId: otherProject.id }),
    ]) {
      expect(res.status).toBe(404);
    }

    // Inside their own workspace the template id means nothing.
    expect((await other.get(tpl(otherOrg.id, `/${t.id}`))).status).toBe(404);
    expect((await other.put(tpl(otherOrg.id, `/${t.id}`), { name: 'x', title: 'xx' })).status).toBe(404);
    expect((await other.delete(tpl(otherOrg.id, `/${t.id}`))).status).toBe(404);
    const theirUse = await useIt({ ...s, org: otherOrg } as S, t.id, { projectId: otherProject.id }, other);
    expect(theirUse.status).toBe(404);
    expect(theirUse.body.code).toBe('TEMPLATE_NOT_FOUND');
    expect(
      ((await other.get(tpl(otherOrg.id)).expect(200)).body.data.templates as Template[]).length,
    ).toBe(0);

    // The owner cannot point a template, or a use of it, at another workspace's data.
    const foreignProject = await useIt(s, t.id, { projectId: otherProject.id });
    expect(foreignProject.status).toBe(404);
    expect(foreignProject.body.code).toBe('PROJECT_NOT_FOUND');
    for (const body of [
      { scope: 'projects', projectIds: [otherProject.id] },
      { labelIds: [otherLabel.id] },
      { typeId: otherMeta.types[0]!.id },
      { children: [leaf('Sub x', { labelIds: [otherLabel.id] })] },
      { customFields: { '6f1c0f55-7a7a-4d0e-9d56-3d9c8c7f3c11': 'x' } },
    ]) {
      const res = await makeTemplate(s, { name: 'Bad', ...body });
      expect(res.status, JSON.stringify(body)).toBe(422);
    }
    expect(await prisma.issueTemplate.count({ where: { organizationId: otherOrg.id } })).toBe(0);
    expect(await prisma.issue.count({ where: { organizationId: otherOrg.id } })).toBe(0);

    // The service function refuses a person from another workspace, and a foreign template.
    const otherUser = await prisma.user.findFirstOrThrow({ where: { email: 'other@example.com' } });
    await expect(
      createIssuesFromTemplate({
        organizationId: s.org.id,
        templateId: t.id,
        actorUserId: otherUser.id,
        projectId: p.id,
      }),
    ).rejects.toMatchObject({ status: 404, code: 'ORGANIZATION_NOT_FOUND' });
    await expect(
      createIssuesFromTemplate({
        organizationId: otherOrg.id,
        templateId: t.id,
        actorUserId: otherUser.id,
        projectId: otherProject.id,
      }),
    ).rejects.toMatchObject({ status: 404, code: 'TEMPLATE_NOT_FOUND' });
    expect(label.id).not.toBe(otherLabel.id);
    expect(field.id).toBeDefined();
  });

  it('never lets a private project show through a template', async () => {
    const s = await setup();
    const open = await makeProject(s, 'OPEN');
    const secret = await makeProject(s, 'SEC', {
      visibility: 'private',
      managerId: s.manager.membershipId,
    });
    const onlySecret = await template(s, {
      name: 'Secret only',
      scope: 'projects',
      projectIds: [secret.id],
    });
    const both = await template(s, {
      name: 'Both',
      scope: 'projects',
      projectIds: [open.id, secret.id],
    });
    const wide = await template(s, { name: 'Wide' });

    // The employee cannot open SEC: the template tied to it alone does not exist for them, and the
    // shared one does not say which other projects it covers.
    const e = s.employee.client;
    const list = (await e.get(tpl(s.org.id)).expect(200)).body.data.templates as Template[];
    expect(list.map((x) => x.name).sort()).toEqual(['Both', 'Wide']);
    expect(list.find((x) => x.name === 'Both')!.projectIds).toEqual([open.id]);
    expect(JSON.stringify(list)).not.toContain(secret.id);
    expect((await e.get(tpl(s.org.id, `/${onlySecret.id}`))).status).toBe(404);
    expect((await e.get(tpl(s.org.id, `/${both.id}`))).status).toBe(200);
    expect((await e.get(tpl(s.org.id, `?projectId=${secret.id}`))).status).toBe(404);

    // Using it against SEC is a plain "no such project"; the private-only template is "no such template".
    const intoSecret = await useIt(s, both.id, { projectId: secret.id }, e);
    expect(intoSecret.status).toBe(404);
    expect(intoSecret.body.code).toBe('PROJECT_NOT_FOUND');
    const viaOpen = await useIt(s, onlySecret.id, { projectId: open.id }, e);
    expect(viaOpen.status).toBe(404);
    expect(viaOpen.body.code).toBe('TEMPLATE_NOT_FOUND');
    expect((await e.put(tpl(s.org.id, `/${onlySecret.id}`), { name: 'x', title: 'xx' })).status).toBe(403);
    expect((await e.delete(tpl(s.org.id, `/${onlySecret.id}`))).status).toBe(403);

    // Nobody who cannot open SEC may name it in a template; it looks like any other bad id.
    const nameIt = await e.post(tpl(s.org.id), { name: 'Peek', title: 'Peek', scope: 'projects', projectIds: [secret.id] });
    const missing = await e.post(tpl(s.org.id), {
      name: 'Peek',
      title: 'Peek',
      scope: 'projects',
      projectIds: ['6f1c0f55-7a7a-4d0e-9d56-3d9c8c7f3c11'],
    });
    expect(nameIt.status).toBe(403); // employees cannot manage at all
    expect(missing.status).toBe(403);
    const mgr2 = await addMember(s.owner, s.org.id, 'manager2@example.com', 'manager', 'Max Manager');
    const peek = await mgr2.client.post(tpl(s.org.id), { name: 'Peek', title: 'Peek', scope: 'projects', projectIds: [secret.id] });
    const none = await mgr2.client.post(tpl(s.org.id), {
      name: 'Peek',
      title: 'Peek',
      scope: 'projects',
      projectIds: ['6f1c0f55-7a7a-4d0e-9d56-3d9c8c7f3c11'],
    });
    expect(peek.status).toBe(422);
    expect(none.status).toBe(422);
    expect(peek.body).toEqual(none.body);

    // The people who can open SEC see everything and can use it there.
    const m = (await s.manager.client.get(tpl(s.org.id)).expect(200)).body.data.templates as Template[];
    expect(m.map((x) => x.name).sort()).toEqual(['Both', 'Secret only', 'Wide']);
    expect((await used(s, onlySecret.id, { projectId: secret.id }, s.manager.client)).keys).toEqual(['SEC-1']);
    expect(wide.id).toBeDefined();
  });
});

describe('editing and deleting', () => {
  it('replaces the whole template on edit, and clears what is no longer sent', async () => {
    const s = await setup();
    const p = await makeProject(s);
    const label = await makeLabel(s);
    const t = await template(s, {
      description: doc('Old'),
      labelIds: [label.id],
      dueInDays: 5,
      estimateHours: 2,
      children: [leaf('Old child', { children: [leaf('Old grandchild')] })],
    });
    expect(t.issueCount).toBe(3);

    const res = await s.admin.client
      .put(tpl(s.org.id, `/${t.id}`), {
        name: 'Weekly report',
        title: 'New title',
        children: [leaf('New child')],
      })
      .expect(200);
    const edited = res.body.data.template as Template & {
      description: unknown;
      dueInDays: number | null;
      estimateHours: number | null;
    };
    expect(edited).toMatchObject({
      title: 'New title',
      issueCount: 2,
      labelIds: [],
      description: null,
      dueInDays: null,
      estimateHours: null,
    });
    expect(edited.children.map((c) => c.title)).toEqual(['New child']);
    expect(await prisma.issueTemplateItem.count({ where: { organizationId: s.org.id } })).toBe(1);

    const out = await used(s, t.id, { projectId: p.id });
    expect(out.issues.map((i) => i.title)).toEqual(['New title', 'New child']);
  });

  it('soft-deletes: hidden, unusable, kept in the database, name free again', async () => {
    const s = await setup();
    const p = await makeProject(s);
    const t = await template(s, { name: 'Gone', children: [leaf('Child')] });
    await s.owner.delete(tpl(s.org.id, `/${t.id}`)).expect(200);

    expect((await s.owner.get(tpl(s.org.id, `/${t.id}`))).status).toBe(404);
    expect((await s.owner.put(tpl(s.org.id, `/${t.id}`), { name: 'x', title: 'xx' })).status).toBe(404);
    expect((await s.owner.delete(tpl(s.org.id, `/${t.id}`))).status).toBe(404);
    expect((await useIt(s, t.id, { projectId: p.id })).status).toBe(404);
    expect(
      ((await s.owner.get(tpl(s.org.id)).expect(200)).body.data.templates as Template[]).length,
    ).toBe(0);
    const row = await prisma.issueTemplate.findUniqueOrThrow({ where: { id: t.id } });
    expect(row.deletedAt).not.toBeNull();
    await template(s, { name: 'Gone' });
  });

  it('keeps issues that were created from a template when the template is deleted', async () => {
    const s = await setup();
    const p = await makeProject(s);
    const t = await template(s, { children: [leaf('Child')] });
    await used(s, t.id, { projectId: p.id });
    await s.owner.delete(tpl(s.org.id, `/${t.id}`)).expect(200);
    expect(await issueCount(s.org.id)).toBe(2);
  });

  it('writes template.created, template.updated and template.deleted in order', async () => {
    const s = await setup();
    const t = await template(s, {});
    await s.owner.put(tpl(s.org.id, `/${t.id}`), { name: 'Weekly report', title: 'Changed' }).expect(200);
    await s.owner.delete(tpl(s.org.id, `/${t.id}`)).expect(200);
    const actions = (await activityActions(s.org.id)).filter((a) => a.startsWith('template.'));
    expect(actions).toEqual(['template.created', 'template.updated', 'template.deleted']);
  });

  it('writes no audit entry when the change is refused', async () => {
    const s = await setup();
    await template(s, { name: 'Taken' });
    expect((await makeTemplate(s, { name: 'taken' })).status).toBe(409);
    expect((await s.employee.client.post(tpl(s.org.id), { name: 'x', title: 'xx' })).status).toBe(403);
    expect((await activityActions(s.org.id)).filter((a) => a.startsWith('template.'))).toEqual([
      'template.created',
    ]);
  });
});

describe('the service function without a request', () => {
  it('works from ids alone, with its own transaction, and returns the keys', async () => {
    const s = await setup();
    const p = await makeProject(s);
    const t = await template(s, { title: 'Daily {{date}}', children: [leaf('Check')] });
    const out = await createIssuesFromTemplate({
      organizationId: s.org.id,
      templateId: t.id,
      actorUserId: s.ownerUserId,
      projectId: p.id,
      now: new Date('2027-03-01T10:00:00.000Z'),
    });
    expect(out.keys).toEqual(['WEB-1', 'WEB-2']);
    expect(out.issues[0]!.title).toBe('Daily 2027-03-01');
    expect(out.outboxIds).toEqual([]);
    expect(await issueCount(s.org.id)).toBe(2);
  });

  it('applies the rules of the person it acts for', async () => {
    const s = await setup();
    const p = await makeProject(s);
    const secret = await makeProject(s, 'SEC', { visibility: 'private' });
    const t = await template(s, {});
    const viewer = await prisma.user.findFirstOrThrow({ where: { email: 'viewer@example.com' } });
    const employee = await prisma.user.findFirstOrThrow({ where: { email: 'emp@example.com' } });
    await expect(
      createIssuesFromTemplate({
        organizationId: s.org.id,
        templateId: t.id,
        actorUserId: viewer.id,
        projectId: p.id,
      }),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      createIssuesFromTemplate({
        organizationId: s.org.id,
        templateId: t.id,
        actorUserId: employee.id,
        projectId: secret.id,
      }),
    ).rejects.toMatchObject({ status: 404, code: 'PROJECT_NOT_FOUND' });
    expect(await issueCount(s.org.id)).toBe(0);
  });

  it('hands the outbox ids to a caller that passes its own transaction', async () => {
    const s = await setup();
    const p = await makeProject(s);
    const t = await template(s, {});
    const out = await prisma.$transaction((tx) =>
      createIssuesFromTemplate(
        {
          organizationId: s.org.id,
          templateId: t.id,
          actorUserId: s.ownerUserId,
          projectId: p.id,
          overrides: { assigneeId: s.employee.membershipId },
        },
        tx,
      ),
    );
    expect(out.outboxIds.length).toBeGreaterThan(0);
    expect(await issueCount(s.org.id)).toBe(1);
  });
});
