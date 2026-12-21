import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '../src/lib/prisma';
import * as audit from '../src/modules/audit/audit.service';
import * as ptRepo from '../src/modules/project-templates/project-templates.repository';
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

async function setup() {
  const owner = await signedInClient('owner@example.com', 'Olive Owner');
  const org = await createOrg(owner, 'Acme Studio');
  const admin = await addMember(owner, org.id, 'admin@example.com', 'admin', 'Adam Admin');
  const manager = await addMember(owner, org.id, 'manager@example.com', 'manager', 'Mia Manager');
  const lead = await addMember(owner, org.id, 'lead@example.com', 'team_lead', 'Lee Lead');
  const employee = await addMember(owner, org.id, 'emp@example.com', 'employee', 'Eli Employee');
  const viewer = await addMember(owner, org.id, 'viewer@example.com', 'viewer', 'Vera Viewer');
  const ownerMember = await prisma.organizationMember.findFirstOrThrow({
    where: { organizationId: org.id, user: { email: 'owner@example.com' } },
  });
  return { owner, ownerMemberId: ownerMember.id, org, admin, manager, lead, employee, viewer };
}
type S = Awaited<ReturnType<typeof setup>>;

const base = (orgId: string) => `/organizations/${orgId}`;
const ptpl = (orgId: string, rest = '') => `${base(orgId)}/project-templates${rest}`;

type Warning = {
  kind: string;
  id: string;
  name: string | null;
  reason: string;
  missingFields?: string[];
};
type Template = {
  id: string;
  name: string;
  description: string | null;
  visibility: string;
  reviewRequired: boolean;
  testingRequired: boolean;
  milestones: { name: string; description: string | null; dueOffsetDays: number | null }[];
  fields: { id: string; name: string }[];
  issueTemplates: { id: string; name: string; issueCount: number }[];
  warnings: Warning[];
  canManage: boolean;
};
type Made = {
  project: {
    id: string;
    key: string;
    name: string;
    visibility: string;
    reviewRequired: boolean;
    testingRequired: boolean;
    owner: { id: string } | null;
    startDate: string | null;
    milestones: { name: string; dueDate: string | null }[];
    access: { canManage: boolean };
  };
  issueKeys: string[];
  warnings: Warning[];
};

async function makeProject(s: S, key = 'SRC', extra: object = {}, who = s.owner) {
  const res = await who
    .post(`${base(s.org.id)}/projects`, { key, name: `Project ${key}`, ...extra })
    .expect(201);
  return res.body.data.project as { id: string; key: string };
}
async function makeField(s: S, body: object) {
  const res = await s.owner.post(`${base(s.org.id)}/custom-fields`, body).expect(201);
  return res.body.data.field as { id: string; name: string };
}
async function makeIssueTemplate(s: S, body: object = {}) {
  const res = await s.owner
    .post(`${base(s.org.id)}/issue-templates`, { name: 'Kick-off', title: 'Kick off {{project}}', ...body })
    .expect(201);
  return res.body.data.template as { id: string; name: string };
}
async function template(s: S, body: object = {}, who = s.owner) {
  const res = await who.post(ptpl(s.org.id), { name: 'Website', ...body });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.data.template as Template;
}
const useIt = (s: S, id: string, body: object = {}, who = s.owner) =>
  who.post(ptpl(s.org.id, `/${id}/projects`), {
    key: 'NEW',
    name: 'New site',
    startDate: '2027-03-01',
    ...body,
  });
async function used(s: S, id: string, body: object = {}, who = s.owner) {
  const res = await useIt(s, id, body, who);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.data as Made;
}
const counts = (orgId: string) =>
  Promise.all([
    prisma.project.count({ where: { organizationId: orgId } }),
    prisma.milestone.count({ where: { organizationId: orgId } }),
    prisma.customFieldProject.count({ where: { organizationId: orgId } }),
    prisma.issue.count({ where: { organizationId: orgId } }),
  ]);

describe('creating a template from scratch', () => {
  it('stores the settings, milestones, fields and starter issue templates', async () => {
    const s = await setup();
    const field = await makeField(s, { name: 'Region', type: 'text' });
    const it1 = await makeIssueTemplate(s);
    const t = await template(s, {
      description: 'Our usual site',
      visibility: 'private',
      reviewRequired: false,
      milestones: [
        { name: 'Kick-off', dueOffsetDays: 0 },
        { name: 'Launch', description: 'Go live', dueOffsetDays: 30 },
        { name: 'Retro' },
      ],
      fieldIds: [field.id],
      issueTemplateIds: [it1.id],
    });
    expect(t).toMatchObject({
      name: 'Website',
      description: 'Our usual site',
      visibility: 'private',
      reviewRequired: false,
      testingRequired: true,
      canManage: true,
    });
    expect(t.milestones.map((m) => [m.name, m.dueOffsetDays])).toEqual([
      ['Kick-off', 0],
      ['Launch', 30],
      ['Retro', null],
    ]);
    expect(t.fields.map((f) => f.id)).toEqual([field.id]);
    expect(t.issueTemplates).toEqual([{ id: it1.id, name: 'Kick-off', issueCount: 1 }]);
    expect(t.warnings).toEqual([]);
    expect(await activityActions(s.org.id)).toContain('project_template.created');
  });

  it('refuses more than 20 starter issue templates', async () => {
    const s = await setup();
    const ids: string[] = [];
    for (let i = 0; i < 21; i++) ids.push((await makeIssueTemplate(s, { name: `T${i}` })).id);
    const res = await s.owner.post(ptpl(s.org.id), { name: 'Too many', issueTemplateIds: ids });
    expect(res.status).toBe(422);
    expect(
      (await s.owner.post(ptpl(s.org.id), { name: 'Twenty', issueTemplateIds: ids.slice(0, 20) }))
        .status,
    ).toBe(201);
  });

  it('refuses an issue template that is limited to projects', async () => {
    const s = await setup();
    const p = await makeProject(s);
    const limited = await makeIssueTemplate(s, {
      name: 'Limited',
      scope: 'projects',
      projectIds: [p.id],
    });
    const res = await s.owner.post(ptpl(s.org.id), { name: 'A', issueTemplateIds: [limited.id] });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe('PROJECT_TEMPLATE_ISSUE_TEMPLATE_SCOPE');
  });

  it('replaces everything on edit and writes an audit entry', async () => {
    const s = await setup();
    const t = await template(s, { milestones: [{ name: 'One', dueOffsetDays: 1 }] });
    const res = await s.owner
      .put(ptpl(s.org.id, `/${t.id}`), {
        name: 'Renamed',
        milestones: [{ name: 'Two', dueOffsetDays: 2 }],
      })
      .expect(200);
    expect(res.body.data.template.name).toBe('Renamed');
    expect(res.body.data.template.milestones.map((m: { name: string }) => m.name)).toEqual(['Two']);
    expect(await activityActions(s.org.id)).toContain('project_template.updated');
  });
});

describe('creating a template from a project', () => {
  it('copies settings, milestones as offsets and linked fields, and nothing else', async () => {
    const s = await setup();
    const p = await makeProject(s, 'SRC', { visibility: 'private', startDate: '2027-03-01' });
    await s.owner
      .patch(`${base(s.org.id)}/projects/${p.id}`, { reviewRequired: false, testingRequired: false })
      .expect(200);
    for (const m of [
      { name: 'Kick-off', dueDate: '2027-03-01' },
      { name: 'Beta', dueDate: '2027-03-31' },
      { name: 'Someday' },
    ]) {
      await s.owner.post(`${base(s.org.id)}/projects/${p.id}/milestones`, m).expect(201);
    }
    const field = await makeField(s, { name: 'Region', type: 'text', scope: 'projects', projectIds: [p.id] });
    // Things that must NOT be copied: an issue, a comment, a member.
    const issue = (
      await s.owner
        .post(`${base(s.org.id)}/issues`, { projectId: p.id, title: 'Secret plan' })
        .expect(201)
    ).body.data.issue as { id: string };
    await s.owner
      .post(`${base(s.org.id)}/issues/${issue.id}/comments`, {
        body: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hush' }] }] },
      })
      .expect(201);
    await s.owner
      .post(`${base(s.org.id)}/projects/${p.id}/members`, { memberId: s.employee.membershipId })
      .expect(201);
    const before = await counts(s.org.id);

    const res = await s.owner
      .post(ptpl(s.org.id, '/from-project'), { name: 'From SRC', projectId: p.id })
      .expect(201);
    const t = res.body.data.template as Template;

    expect(t).toMatchObject({ visibility: 'private', reviewRequired: false, testingRequired: false });
    expect(t.milestones.map((m) => [m.name, m.dueOffsetDays])).toEqual([
      ['Kick-off', 0],
      ['Beta', 30],
      ['Someday', null],
    ]);
    expect(t.fields.map((f) => f.id)).toEqual([field.id]);
    expect(t.issueTemplates).toEqual([]);
    // Nothing of the issue, the comment or the member is in the template.
    const text = JSON.stringify(res.body);
    for (const leak of ['Secret plan', 'Hush', 'Eli Employee', p.id]) {
      expect(text.includes(leak), leak).toBe(false);
    }
    // And nothing was created or changed in the source project.
    expect(await counts(s.org.id)).toEqual(before);
    expect(await prisma.projectMember.count({ where: { projectId: p.id } })).toBe(1);
  });

  it('uses the created date when the project has no start date, and attaches issue templates', async () => {
    const s = await setup();
    const p = await makeProject(s, 'SRC');
    const created = (await prisma.project.findUniqueOrThrow({ where: { id: p.id } })).createdAt;
    const due = new Date(created.getTime() + 10 * 86_400_000).toISOString().slice(0, 10);
    await s.owner
      .post(`${base(s.org.id)}/projects/${p.id}/milestones`, { name: 'Ten days', dueDate: due })
      .expect(201);
    const it1 = await makeIssueTemplate(s);
    const res = await s.owner
      .post(ptpl(s.org.id, '/from-project'), {
        name: 'From SRC',
        projectId: p.id,
        issueTemplateIds: [it1.id],
      })
      .expect(201);
    expect(res.body.data.template.milestones[0].dueOffsetDays).toBe(10);
    expect(res.body.data.template.issueTemplates.map((i: { id: string }) => i.id)).toEqual([it1.id]);
  });

  it('answers 404 for a private project the caller cannot open', async () => {
    const s = await setup();
    const p = await makeProject(s, 'PRV', { visibility: 'private' });
    // The manager is not a member of it, so it does not exist for them.
    const res = await s.manager.client.post(ptpl(s.org.id, '/from-project'), {
      name: 'Peek',
      projectId: p.id,
    });
    expect(res.status).toBe(404);
    expect(res.body.code).toBe('PROJECT_NOT_FOUND');
    // An admin sees every project, so they may save it.
    await s.admin.client
      .post(ptpl(s.org.id, '/from-project'), { name: 'Admin copy', projectId: p.id })
      .expect(201);
  });
});

describe('creating a project from a template', () => {
  it('applies settings, milestone dates from offsets, fields, starter issues and the owner role', async () => {
    const s = await setup();
    const field = await makeField(s, {
      name: 'Region',
      type: 'text',
      scope: 'projects',
      projectIds: [(await makeProject(s, 'OLD')).id],
    });
    const it1 = await makeIssueTemplate(s, {
      name: 'Kick-off',
      title: 'Kick off {{project}}',
      children: [{ title: 'Invite {{creator}}' }],
    });
    const t = await template(s, {
      visibility: 'private',
      reviewRequired: false,
      testingRequired: false,
      milestones: [
        { name: 'Kick-off', dueOffsetDays: 0 },
        { name: 'Launch', dueOffsetDays: 31 },
        { name: 'Open' },
      ],
      fieldIds: [field.id],
      issueTemplateIds: [it1.id],
    });

    const out = await used(s, t.id, { description: 'Hi' }, s.manager.client);

    expect(out.warnings).toEqual([]);
    expect(out.issueKeys).toEqual(['NEW-1', 'NEW-2']);
    expect(out.project).toMatchObject({
      key: 'NEW',
      name: 'New site',
      visibility: 'private',
      reviewRequired: false,
      testingRequired: false,
      startDate: '2027-03-01',
    });
    expect(out.project.milestones.map((m) => [m.name, m.dueDate])).toEqual([
      ['Kick-off', '2027-03-01'],
      ['Launch', '2027-04-01'],
      ['Open', null],
    ]);
    // The creator is the project's owner and can manage it, exactly as after a normal create.
    expect(out.project.owner?.id).toBe(s.manager.membershipId);
    expect(out.project.access.canManage).toBe(true);
    // The field is linked to the new project.
    expect(
      await prisma.customFieldProject.count({ where: { fieldId: field.id, projectId: out.project.id } }),
    ).toBe(1);
    // Variables are filled with the NEW project's name and the creator.
    const issues = await prisma.issue.findMany({
      where: { projectId: out.project.id },
      orderBy: { number: 'asc' },
    });
    expect(issues.map((i) => i.title)).toEqual(['Kick off New site', 'Invite Mia Manager']);
    expect(await activityActions(s.org.id)).toContain('project_template.used');
  });

  it('writes an audit entry with counts and the new project id, never content', async () => {
    const s = await setup();
    const it1 = await makeIssueTemplate(s, { title: 'Confidential {{project}}' });
    const t = await template(s, {
      milestones: [{ name: 'Secret milestone', dueOffsetDays: 3 }],
      issueTemplateIds: [it1.id],
    });
    const out = await used(s, t.id);
    const row = await prisma.activityLog.findFirstOrThrow({
      where: { organizationId: s.org.id, action: 'project_template.used' },
    });
    expect(row.resourceId).toBe(t.id);
    expect(row.metadata).toMatchObject({
      projectId: out.project.id,
      milestones: 1,
      fields: 0,
      issues: 1,
      issueTemplates: 1,
    });
    const text = JSON.stringify(row.metadata);
    expect(text).not.toContain('Secret milestone');
    expect(text).not.toContain('Confidential');
  });

  it('refuses a taken key before anything is created', async () => {
    const s = await setup();
    await makeProject(s, 'NEW');
    const t = await template(s, { milestones: [{ name: 'One', dueOffsetDays: 1 }] });
    const before = await counts(s.org.id);
    const res = await useIt(s, t.id);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('PROJECT_KEY_TAKEN');
    expect(await counts(s.org.id)).toEqual(before);
  });
});

describe('nothing is ever half created', () => {
  async function fullTemplate(s: S) {
    const field = await makeField(s, {
      name: 'Region',
      type: 'text',
      scope: 'projects',
      projectIds: [(await makeProject(s, 'OLD')).id],
    });
    const it1 = await makeIssueTemplate(s);
    return template(s, {
      milestones: [{ name: 'One', dueOffsetDays: 1 }],
      fieldIds: [field.id],
      issueTemplateIds: [it1.id],
    });
  }
  const gone = async (s: S) => {
    expect(await prisma.project.count({ where: { organizationId: s.org.id, key: 'NEW' } })).toBe(0);
    const actions = await activityActions(s.org.id);
    expect(actions.filter((a) => a === 'project_template.used')).toEqual([]);
    const created = await prisma.activityLog.findMany({
      where: { organizationId: s.org.id, action: 'project.created' },
    });
    expect(created.filter((r) => (r.metadata as { key?: string } | null)?.key === 'NEW')).toEqual([]);
  };

  it('removes the project when the last step (the audit entry) fails', async () => {
    const s = await setup();
    const t = await fullTemplate(s);
    const before = await counts(s.org.id);
    const real = audit.record;
    vi.spyOn(audit, 'record').mockImplementation((db, input) => {
      if (input.action === 'project_template.used') throw new Error('boom');
      return real(db, input);
    });
    const res = await useIt(s, t.id);
    expect(res.status).toBe(500);
    expect(await counts(s.org.id)).toEqual(before);
    await gone(s);
  });

  it('removes the project when applying the milestones and fields fails in the middle', async () => {
    const s = await setup();
    const t = await fullTemplate(s);
    const before = await counts(s.org.id);
    vi.spyOn(ptRepo, 'linkFieldsToProject').mockRejectedValue(new Error('boom'));
    const res = await useIt(s, t.id);
    expect(res.status).toBe(500);
    // The milestones were written in the same transaction as the failed link, so they are gone too.
    expect(await counts(s.org.id)).toEqual(before);
    await gone(s);
  });

  it('removes the project, its milestones and its issues when an issue fails after the first', async () => {
    const s = await setup();
    const a = await makeIssueTemplate(s, { name: 'A', title: 'Step A' });
    const b = await makeIssueTemplate(s, { name: 'B', title: 'Step B' });
    const t = await template(s, {
      milestones: [{ name: 'One', dueOffsetDays: 1 }],
      issueTemplateIds: [a.id, b.id],
    });
    const before = await counts(s.org.id);
    const real = audit.record;
    let issuesLogged = 0;
    vi.spyOn(audit, 'record').mockImplementation((db, input) => {
      if (input.action === 'issue.created' && ++issuesLogged === 2) throw new Error('boom');
      return real(db, input);
    });
    const res = await useIt(s, t.id);
    expect(res.status).toBe(500);
    expect(issuesLogged).toBe(2);
    expect(await counts(s.org.id)).toEqual(before);
    await gone(s);
  });

  it('can be repeated once the failure is gone, with the same key', async () => {
    const s = await setup();
    const t = await fullTemplate(s);
    vi.spyOn(ptRepo, 'linkFieldsToProject').mockRejectedValueOnce(new Error('boom'));
    expect((await useIt(s, t.id)).status).toBe(500);
    const out = await used(s, t.id);
    expect(out.project.key).toBe('NEW');
    expect(out.issueKeys).toEqual(['NEW-1']);
  });
});

describe('parts that went missing', () => {
  it('skips a deleted custom field and a deleted issue template with a warning, not an error', async () => {
    const s = await setup();
    const field = await makeField(s, {
      name: 'Region',
      type: 'text',
      scope: 'projects',
      projectIds: [(await makeProject(s, 'OLD')).id],
    });
    const keep = await makeIssueTemplate(s, { name: 'Keep', title: 'Keep' });
    const drop = await makeIssueTemplate(s, { name: 'Drop', title: 'Drop' });
    const t = await template(s, {
      fieldIds: [field.id],
      issueTemplateIds: [drop.id, keep.id],
    });
    await s.owner.delete(`${base(s.org.id)}/custom-fields/${field.id}`).expect(200);
    await s.owner.delete(`${base(s.org.id)}/issue-templates/${drop.id}`).expect(200);

    // Reading shows the same warnings.
    const read = (await s.owner.get(ptpl(s.org.id, `/${t.id}`)).expect(200)).body.data.template as Template;
    expect(read.fields).toEqual([]);
    expect(read.issueTemplates.map((i) => i.name)).toEqual(['Keep']);
    expect(read.warnings.map((w) => [w.kind, w.reason]).sort()).toEqual([
      ['field', 'deleted'],
      ['issue_template', 'deleted'],
    ]);

    const out = await used(s, t.id);
    expect(out.issueKeys).toEqual(['NEW-1']);
    expect(out.warnings.map((w) => [w.kind, w.id, w.reason]).sort()).toEqual(
      [
        ['field', field.id, 'deleted'],
        ['issue_template', drop.id, 'deleted'],
      ].sort(),
    );
    expect(await prisma.customFieldProject.count({ where: { projectId: out.project.id } })).toBe(0);
  });

  it('skips an issue template that needs a required field the project does not have, naming it', async () => {
    const s = await setup();
    const other = await makeProject(s, 'OLD');
    // Required, but only for OLD. The issue template stores a value for it.
    const region = await makeField(s, {
      name: 'Region',
      type: 'text',
      required: true,
      scope: 'projects',
      projectIds: [other.id],
    });
    const needs = await makeIssueTemplate(s, {
      name: 'Needs region',
      title: 'Needs',
      customFields: { [region.id]: 'EU' },
    });
    const fine = await makeIssueTemplate(s, { name: 'Fine', title: 'Fine' });
    const t = await template(s, { issueTemplateIds: [needs.id, fine.id] });

    const out = await used(s, t.id);
    expect(out.issueKeys).toEqual(['NEW-1']);
    expect(out.warnings).toHaveLength(1);
    expect(out.warnings[0]).toMatchObject({
      kind: 'issue_template',
      id: needs.id,
      reason: 'required_fields',
      missingFields: ['Region'],
    });
  });

  it('skips an issue template that cannot fill a required field every project has, naming it', async () => {
    const s = await setup();
    await makeField(s, { name: 'Customer', type: 'text', required: true });
    const it1 = await makeIssueTemplate(s, { name: 'Plain', title: 'Plain' });
    const t = await template(s, { issueTemplateIds: [it1.id] });
    const out = await used(s, t.id);
    expect(out.issueKeys).toEqual([]);
    expect(out.warnings[0]).toMatchObject({
      reason: 'required_fields',
      missingFields: ['Customer'],
    });
    // The project itself exists and is complete.
    expect(await prisma.project.count({ where: { organizationId: s.org.id, key: 'NEW' } })).toBe(1);
    expect(await prisma.issue.count({ where: { organizationId: s.org.id } })).toBe(0);
  });
});

describe('the unique name rule', () => {
  it('lets only one of two simultaneous creates with the same name win, in the database', async () => {
    const s = await setup();
    const results = await Promise.all([
      s.owner.post(ptpl(s.org.id), { name: 'Same name' }),
      s.admin.client.post(ptpl(s.org.id), { name: 'same NAME' }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    const loser = results.find((r) => r.status === 409)!;
    expect(loser.body.code).toBe('PROJECT_TEMPLATE_NAME_TAKEN');
    expect(await prisma.projectTemplate.count({ where: { organizationId: s.org.id } })).toBe(1);
  });

  it('refuses the same name at the database level, whatever the code does', async () => {
    const s = await setup();
    const t = await template(s, { name: 'Dup' });
    await expect(
      prisma.projectTemplate.create({ data: { organizationId: s.org.id, name: 'Dup' } }),
    ).rejects.toMatchObject({ code: 'P2002' });
    // Deleting frees the name; deleted rows never collide with each other.
    await s.owner.delete(ptpl(s.org.id, `/${t.id}`)).expect(200);
    const again = await template(s, { name: 'Dup' });
    await s.owner.delete(ptpl(s.org.id, `/${again.id}`)).expect(200);
    await template(s, { name: 'Dup' });
    expect(await activityActions(s.org.id)).toContain('project_template.deleted');
  });

  it('is per workspace', async () => {
    const s = await setup();
    await template(s, { name: 'Shared name' });
    const other = await signedInClient('other@example.com', 'Otto Other');
    const orgB = await createOrg(other, 'Other Org');
    await other.post(ptpl(orgB.id), { name: 'Shared name' }).expect(201);
  });
});

describe('permissions', () => {
  it('lets owners, admins and managers manage, and only people who create projects use', async () => {
    const s = await setup();
    const t = await template(s, { name: 'Base' });
    for (const [who, name] of [
      [s.owner, 'by owner'],
      [s.admin.client, 'by admin'],
      [s.manager.client, 'by manager'],
    ] as const) {
      await who.post(ptpl(s.org.id), { name }).expect(201);
    }
    for (const who of [s.lead.client, s.employee.client, s.viewer.client]) {
      expect((await who.post(ptpl(s.org.id), { name: 'nope' })).status).toBe(403);
      expect((await who.put(ptpl(s.org.id, `/${t.id}`), { name: 'nope' })).status).toBe(403);
      expect((await who.delete(ptpl(s.org.id, `/${t.id}`))).status).toBe(403);
      expect((await who.get(ptpl(s.org.id))).status).toBe(403);
      expect((await who.get(ptpl(s.org.id, `/${t.id}`))).status).toBe(403);
      expect((await useIt(s, t.id, { key: 'LTR' }, who)).status).toBe(403);
      expect(
        (await who.post(ptpl(s.org.id, '/from-project'), { name: 'x', projectId: t.id })).status,
      ).toBe(403);
    }
    // A manager and an admin may use one and manage it.
    expect((await s.manager.client.get(ptpl(s.org.id, `/${t.id}`)).expect(200)).body.data.template.canManage).toBe(true);
    await s.admin.client.put(ptpl(s.org.id, `/${t.id}`), { name: 'Base 2' }).expect(200);
    await s.manager.client.delete(ptpl(s.org.id, `/${t.id}`)).expect(200);
  });

  it('answers 404 to a stranger on every path', async () => {
    const s = await setup();
    const t = await template(s);
    const stranger = await signedInClient('stranger@example.com', 'Sam Stranger');
    const calls = [
      () => stranger.get(ptpl(s.org.id)),
      () => stranger.post(ptpl(s.org.id), { name: 'x' }),
      () => stranger.get(ptpl(s.org.id, `/${t.id}`)),
      () => stranger.put(ptpl(s.org.id, `/${t.id}`), { name: 'x' }),
      () => stranger.delete(ptpl(s.org.id, `/${t.id}`)),
      () => stranger.post(ptpl(s.org.id, '/from-project'), { name: 'x', projectId: t.id }),
      () => useIt(s, t.id, {}, stranger),
    ];
    for (const call of calls) {
      const res = await call();
      expect(res.status, `${res.request.method} ${res.request.url}`).toBe(404);
      expect(res.body.code).toBe('ORGANIZATION_NOT_FOUND');
    }
    expect(await prisma.projectTemplate.count({ where: { organizationId: s.org.id } })).toBe(1);
    expect(await prisma.project.count({ where: { organizationId: s.org.id } })).toBe(0);
  });
});

describe('workspace walls', () => {
  async function twoTenants() {
    const a = await setup();
    const bob = await signedInClient('bob@b.example', 'Bob B');
    const orgB = await createOrg(bob, 'Tenant B');
    return { a, bob, orgB };
  }

  it("does not show or change A's templates through B's own path", async () => {
    const { a, bob, orgB } = await twoTenants();
    const t = await template(a);
    expect((await bob.get(ptpl(orgB.id))).body.data.templates).toEqual([]);
    for (const call of [
      () => bob.get(ptpl(orgB.id, `/${t.id}`)),
      () => bob.put(ptpl(orgB.id, `/${t.id}`), { name: 'Hacked' }),
      () => bob.delete(ptpl(orgB.id, `/${t.id}`)),
      () =>
        bob.post(ptpl(orgB.id, `/${t.id}/projects`), {
          key: 'BOB',
          name: 'Bob project',
          startDate: '2027-03-01',
        }),
    ]) {
      const res = await call();
      expect(res.status).toBe(404);
      expect(res.body.code).toBe('PROJECT_TEMPLATE_NOT_FOUND');
    }
    expect(await prisma.project.count({ where: { organizationId: orgB.id } })).toBe(0);
    expect((await prisma.projectTemplate.findUniqueOrThrow({ where: { id: t.id } })).name).toBe('Website');
  });

  it("refuses another workspace's custom field and issue template", async () => {
    const { a, bob, orgB } = await twoTenants();
    const foreignField = (
      await bob.post(`${base(orgB.id)}/custom-fields`, { name: 'Theirs', type: 'text' }).expect(201)
    ).body.data.field as { id: string };
    const foreignIssueTemplate = (
      await bob
        .post(`${base(orgB.id)}/issue-templates`, { name: 'Theirs', title: 'Theirs' })
        .expect(201)
    ).body.data.template as { id: string };

    const f = await a.owner.post(ptpl(a.org.id), { name: 'X', fieldIds: [foreignField.id] });
    expect(f.status).toBe(422);
    expect(f.body.code).toBe('CUSTOM_FIELD_NOT_AVAILABLE');
    const i = await a.owner.post(ptpl(a.org.id), {
      name: 'Y',
      issueTemplateIds: [foreignIssueTemplate.id],
    });
    expect(i.status).toBe(422);
    expect(await prisma.projectTemplate.count({ where: { organizationId: a.org.id } })).toBe(0);

    // The database refuses it too, with composite foreign keys.
    const own = await template(a, { name: 'Own' });
    await expect(
      prisma.projectTemplateField.create({
        data: { organizationId: a.org.id, templateId: own.id, fieldId: foreignField.id },
      }),
    ).rejects.toThrow();
    await expect(
      prisma.projectTemplateIssueTemplate.create({
        data: {
          organizationId: a.org.id,
          templateId: own.id,
          issueTemplateId: foreignIssueTemplate.id,
          position: 0,
        },
      }),
    ).rejects.toThrow();
  });

  it("cannot save B's project as A's template", async () => {
    const { a, bob, orgB } = await twoTenants();
    const bProject = (
      await bob.post(`${base(orgB.id)}/projects`, { key: 'BBB', name: 'B project' }).expect(201)
    ).body.data.project as { id: string };
    const res = await a.owner.post(ptpl(a.org.id, '/from-project'), {
      name: 'Steal',
      projectId: bProject.id,
    });
    expect(res.status).toBe(404);
    expect(res.body.code).toBe('PROJECT_NOT_FOUND');
  });
});
