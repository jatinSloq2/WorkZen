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
  const employee = await addMember(owner, org.id, 'emp@example.com', 'employee', 'Eli Employee');
  const viewer = await addMember(owner, org.id, 'viewer@example.com', 'viewer', 'Vera Viewer');
  return { owner, org, admin, employee, viewer };
}
type S = Awaited<ReturnType<typeof setup>>;

const base = (orgId: string) => `/organizations/${orgId}`;
const fieldsUrl = (orgId: string, rest = '') => `${base(orgId)}/custom-fields${rest}`;
const issuesUrl = (orgId: string, rest = '') => `${base(orgId)}/issues${rest}`;

type Field = {
  id: string;
  name: string;
  options: { id: string; label: string }[];
  projectIds: string[];
  valueCount: number | null;
};
type Issue = {
  id: string;
  status: { id: string; category: string };
  customValues: Record<string, { value: unknown; label: string }>;
};

async function makeProject(s: S, key = 'WEB', extra: object = {}) {
  const res = await s.owner
    .post(`${base(s.org.id)}/projects`, { key, name: `Project ${key}`, ...extra })
    .expect(201);
  return res.body.data.project as { id: string };
}

async function makeField(s: S, body: object) {
  const res = await s.owner.post(fieldsUrl(s.org.id), body).expect(201);
  return res.body.data.field as Field;
}

async function makeIssue(s: S, projectId: string, extra: object = {}) {
  const res = await s.owner
    .post(issuesUrl(s.org.id), { projectId, title: 'An issue', ...extra })
    .expect(201);
  return res.body.data.issue as Issue;
}

const getIssue = async (s: S, id: string) =>
  (await s.owner.get(issuesUrl(s.org.id, `/${id}`)).expect(200)).body.data.issue as Issue;

describe('managing fields', () => {
  it('lets only owners and admins create, change, delete and purge', async () => {
    const s = await setup();
    const body = { name: 'Customer', type: 'text' };
    for (const c of [s.employee.client, s.viewer.client]) {
      expect((await c.post(fieldsUrl(s.org.id), body)).status).toBe(403);
    }
    const created = await s.admin.client.post(fieldsUrl(s.org.id), body).expect(201);
    const id = created.body.data.field.id as string;
    expect(
      (await s.employee.client.patch(fieldsUrl(s.org.id, `/${id}`), { name: 'X' })).status,
    ).toBe(403);
    expect((await s.employee.client.delete(fieldsUrl(s.org.id, `/${id}`))).status).toBe(403);
    await s.admin.client.patch(fieldsUrl(s.org.id, `/${id}`), { name: 'Client' }).expect(200);
    await s.admin.client.delete(fieldsUrl(s.org.id, `/${id}`)).expect(200);
    expect((await s.employee.client.post(fieldsUrl(s.org.id, `/${id}/purge`))).status).toBe(403);
    await s.admin.client.post(fieldsUrl(s.org.id, `/${id}/purge`)).expect(200);
    expect(await activityActions(s.org.id)).toEqual(
      expect.arrayContaining([
        'custom_field.created',
        'custom_field.updated',
        'custom_field.deleted',
        'custom_field.purged',
      ]),
    );
  });

  it('refuses a duplicate name, a select without options and a required checkbox', async () => {
    const s = await setup();
    await makeField(s, { name: 'Customer', type: 'text' });
    const dup = await s.owner.post(fieldsUrl(s.org.id), { name: 'customer', type: 'text' });
    expect(dup.status).toBe(409);
    expect(dup.body.code).toBe('CUSTOM_FIELD_NAME_TAKEN');
    const noOptions = await s.owner.post(fieldsUrl(s.org.id), {
      name: 'Area',
      type: 'single_select',
    });
    expect(noOptions.status).toBe(422);
    const checkbox = await s.owner.post(fieldsUrl(s.org.id), {
      name: 'Blocked',
      type: 'checkbox',
      required: true,
    });
    expect(checkbox.status).toBe(422);
  });

  it('lets a deleted name be used again', async () => {
    const s = await setup();
    const f = await makeField(s, { name: 'Customer', type: 'text' });
    await s.owner.delete(fieldsUrl(s.org.id, `/${f.id}`)).expect(200);
    await makeField(s, { name: 'Customer', type: 'text' });
  });

  it('needs at least one project for a project-scoped field', async () => {
    const s = await setup();
    const res = await s.owner.post(fieldsUrl(s.org.id), {
      name: 'Scoped',
      type: 'text',
      scope: 'projects',
      projectIds: [],
    });
    expect(res.status).toBe(422);
  });
});

describe('values for each type', () => {
  it('stores and shows every type', async () => {
    const s = await setup();
    const p = await makeProject(s);
    const member = s.employee.membershipId;
    const text = await makeField(s, { name: 'Customer', type: 'text' });
    const num = await makeField(s, { name: 'Points', type: 'number' });
    const date = await makeField(s, { name: 'Release', type: 'date' });
    const single = await makeField(s, {
      name: 'Area',
      type: 'single_select',
      options: ['UI', 'API'],
    });
    const multi = await makeField(s, {
      name: 'Tags',
      type: 'multi_select',
      options: ['a', 'b', 'c'],
    });
    const check = await makeField(s, { name: 'Blocked', type: 'checkbox' });
    const person = await makeField(s, { name: 'Reviewer', type: 'person' });
    const link = await makeField(s, { name: 'Spec', type: 'link' });

    const issue = await makeIssue(s, p.id, {
      customFields: {
        [text.id]: '  Globex  ',
        [num.id]: 5.5,
        [date.id]: '2026-12-31',
        [single.id]: single.options[1]!.id,
        [multi.id]: [multi.options[0]!.id, multi.options[2]!.id],
        [check.id]: true,
        [person.id]: member,
        [link.id]: 'https://example.com/spec',
      },
    });
    expect(issue.customValues[text.id]).toMatchObject({ value: 'Globex', label: 'Globex' });
    expect(issue.customValues[num.id]!.value).toBe(5.5);
    expect(issue.customValues[date.id]!.value).toBe('2026-12-31');
    expect(issue.customValues[single.id]!.label).toBe('API');
    expect(issue.customValues[multi.id]!.label).toBe('a, c');
    expect(issue.customValues[check.id]!.value).toBe(true);
    expect(issue.customValues[person.id]!.label).toBe('Eli Employee');
    expect(issue.customValues[link.id]!.value).toBe('https://example.com/spec');

    const rows = await prisma.customFieldValue.count({ where: { issueId: issue.id } });
    expect(rows).toBe(8);
  });

  it('rejects bad values with an error on that field', async () => {
    const s = await setup();
    const p = await makeProject(s);
    const num = await makeField(s, { name: 'Points', type: 'number' });
    const date = await makeField(s, { name: 'Release', type: 'date' });
    const single = await makeField(s, { name: 'Area', type: 'single_select', options: ['UI'] });
    const link = await makeField(s, { name: 'Spec', type: 'link' });
    const person = await makeField(s, { name: 'Reviewer', type: 'person' });
    const cases: [Field, unknown][] = [
      [num, 'five'],
      [num, 1.23456],
      [date, '31/12/2026'],
      [single, '3f1f4b3a-1c3d-4c8f-9a3e-0a0a0a0a0a0a'],
      [link, 'javascript:alert(1)'],
      [person, '3f1f4b3a-1c3d-4c8f-9a3e-0a0a0a0a0a0a'],
    ];
    for (const [f, value] of cases) {
      const res = await s.owner.post(issuesUrl(s.org.id), {
        projectId: p.id,
        title: 'Bad',
        customFields: { [f.id]: value },
      });
      expect(res.status, f.name).toBe(422);
      expect(res.body.errors[`customFields.${f.id}`], f.name).toBeDefined();
    }
    expect(await prisma.issue.count({ where: { organizationId: s.org.id } })).toBe(0);
  });

  it('keeps one row per issue and field, and clears with null', async () => {
    const s = await setup();
    const p = await makeProject(s);
    const text = await makeField(s, { name: 'Customer', type: 'text' });
    const issue = await makeIssue(s, p.id, { customFields: { [text.id]: 'A' } });
    for (const v of ['B', 'C']) {
      await s.owner
        .patch(issuesUrl(s.org.id, `/${issue.id}`), { customFields: { [text.id]: v } })
        .expect(200);
    }
    expect(await prisma.customFieldValue.count({ where: { issueId: issue.id } })).toBe(1);
    expect((await getIssue(s, issue.id)).customValues[text.id]!.value).toBe('C');
    await s.owner
      .patch(issuesUrl(s.org.id, `/${issue.id}`), { customFields: { [text.id]: null } })
      .expect(200);
    expect(await prisma.customFieldValue.count({ where: { issueId: issue.id } })).toBe(0);
  });

  it('refuses a second row for the same issue and field in the database', async () => {
    const s = await setup();
    const p = await makeProject(s);
    const text = await makeField(s, { name: 'Customer', type: 'text' });
    const issue = await makeIssue(s, p.id, { customFields: { [text.id]: 'A' } });
    await expect(
      prisma.customFieldValue.create({
        data: { organizationId: s.org.id, issueId: issue.id, fieldId: text.id, textValue: 'B' },
      }),
    ).rejects.toThrow();
  });
});

describe('required fields', () => {
  it('is enforced on create, on clearing, and on a status change', async () => {
    const s = await setup();
    const p = await makeProject(s);
    const req = await makeField(s, { name: 'Customer', type: 'text', required: true });

    const missing = await s.owner.post(issuesUrl(s.org.id), {
      projectId: p.id,
      title: 'No customer',
    });
    expect(missing.status).toBe(422);
    expect(missing.body.code).toBe('CUSTOM_FIELD_REQUIRED');
    expect(missing.body.errors[`customFields.${req.id}`]).toBeDefined();

    const issue = await makeIssue(s, p.id, { customFields: { [req.id]: 'Globex' } });
    const cleared = await s.owner.patch(issuesUrl(s.org.id, `/${issue.id}`), {
      customFields: { [req.id]: null },
    });
    expect(cleared.status).toBe(422);
    expect(cleared.body.code).toBe('CUSTOM_FIELD_REQUIRED');

    // An issue that existed before the field became required cannot change status until filled.
    const old = await makeIssue(s, p.id, { customFields: { [req.id]: 'x' } });
    await prisma.customFieldValue.deleteMany({ where: { issueId: old.id } });
    await openRules(s.org.id);
    const meta = (await s.owner.get(issuesUrl(s.org.id, '/meta')).expect(200)).body.data;
    const done = meta.statuses.find((x: { category: string }) => x.category === 'done');
    const blocked = await s.owner.post(issuesUrl(s.org.id, `/${old.id}/transition`), {
      statusId: done.id,
    });
    expect(blocked.status).toBe(422);
    expect(blocked.body.code).toBe('CUSTOM_FIELD_REQUIRED');
    await s.owner
      .patch(issuesUrl(s.org.id, `/${old.id}`), { customFields: { [req.id]: 'now' } })
      .expect(200);
    await s.owner
      .post(issuesUrl(s.org.id, `/${old.id}/transition`), { statusId: done.id })
      .expect(200);
  });
});

describe('scope', () => {
  it('does not apply a project field to another project', async () => {
    const s = await setup();
    const a = await makeProject(s, 'AAA');
    const b = await makeProject(s, 'BBB');
    const f = await makeField(s, {
      name: 'Release',
      type: 'text',
      scope: 'projects',
      projectIds: [a.id],
      required: true,
    });
    await makeIssue(s, a.id, { customFields: { [f.id]: 'v1' } });
    // Required for A only: B is not blocked, and sending the field to B is refused.
    const ok = await makeIssue(s, b.id);
    expect(ok.customValues[f.id]).toBeUndefined();
    const res = await s.owner.post(issuesUrl(s.org.id), {
      projectId: b.id,
      title: 'Issue x',
      customFields: { [f.id]: 'v1' },
    });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe('CUSTOM_FIELD_NOT_AVAILABLE');
    const forA = await s.owner.get(fieldsUrl(s.org.id, `?projectId=${a.id}`)).expect(200);
    const forB = await s.owner.get(fieldsUrl(s.org.id, `?projectId=${b.id}`)).expect(200);
    expect(forA.body.data.fields).toHaveLength(1);
    expect(forB.body.data.fields).toHaveLength(0);
  });

  it('hides private project ids from people who cannot see the project', async () => {
    const s = await setup();
    const pub = await makeProject(s, 'PUB');
    const priv = await makeProject(s, 'PRV', { visibility: 'private' });
    await makeField(s, {
      name: 'Release',
      type: 'text',
      scope: 'projects',
      projectIds: [pub.id, priv.id],
    });
    const asOwner = (await s.owner.get(fieldsUrl(s.org.id)).expect(200)).body.data
      .fields as Field[];
    expect(asOwner[0]!.projectIds.sort()).toEqual([pub.id, priv.id].sort());
    const asEmployee = (await s.employee.client.get(fieldsUrl(s.org.id)).expect(200)).body.data
      .fields as Field[];
    expect(asEmployee[0]!.projectIds).toEqual([pub.id]);
    expect(asEmployee[0]!.valueCount).toBeNull();

    const onlyPrivate = await makeField(s, {
      name: 'Secret',
      type: 'text',
      scope: 'projects',
      projectIds: [priv.id],
    });
    const list = (await s.employee.client.get(fieldsUrl(s.org.id)).expect(200)).body.data
      .fields as Field[];
    expect(list.find((f) => f.id === onlyPrivate.id)).toBeUndefined();
  });
});

describe('filters', () => {
  it('filters the list by field values', async () => {
    const s = await setup();
    const p = await makeProject(s);
    const text = await makeField(s, { name: 'Customer', type: 'text' });
    const num = await makeField(s, { name: 'Points', type: 'number' });
    const single = await makeField(s, {
      name: 'Area',
      type: 'single_select',
      options: ['UI', 'API'],
    });
    const check = await makeField(s, { name: 'Blocked', type: 'checkbox' });
    const one = await makeIssue(s, p.id, {
      title: 'One',
      customFields: {
        [text.id]: 'Globex',
        [num.id]: 3,
        [single.id]: single.options[0]!.id,
        [check.id]: true,
      },
    });
    const two = await makeIssue(s, p.id, {
      title: 'Two',
      customFields: { [text.id]: 'Initech', [num.id]: 8, [single.id]: single.options[1]!.id },
    });
    const ids = async (...cf: string[]) => {
      const qs = cf.map((c) => `cf=${encodeURIComponent(c)}`).join('&');
      const res = await s.owner.get(issuesUrl(s.org.id, `?${qs}`)).expect(200);
      return (res.body.data.items as { id: string }[]).map((i) => i.id).sort();
    };
    expect(await ids(`${text.id}:glob`)).toEqual([one.id]);
    expect(await ids(`${num.id}:gte:5`)).toEqual([two.id]);
    expect(await ids(`${num.id}:lte:5`)).toEqual([one.id]);
    expect(await ids(`${single.id}:${single.options[1]!.id}`)).toEqual([two.id]);
    expect(await ids(`${check.id}:true`)).toEqual([one.id]);
    expect(await ids(`${text.id}:glob`, `${num.id}:gte:5`)).toEqual([]);
  });
});

describe('deleting and purging', () => {
  it('hides a deleted field but keeps its values until purge', async () => {
    const s = await setup();
    const p = await makeProject(s);
    const f = await makeField(s, { name: 'Customer', type: 'text' });
    const issue = await makeIssue(s, p.id, { customFields: { [f.id]: 'Globex' } });
    await s.owner.delete(fieldsUrl(s.org.id, `/${f.id}`)).expect(200);

    expect((await getIssue(s, issue.id)).customValues[f.id]).toBeUndefined();
    expect((await s.owner.get(fieldsUrl(s.org.id)).expect(200)).body.data.fields).toHaveLength(0);
    const deleted = (await s.owner.get(fieldsUrl(s.org.id, '?state=deleted')).expect(200)).body.data
      .fields as Field[];
    expect(deleted).toHaveLength(1);
    expect(deleted[0]!.valueCount).toBe(1);
    expect(await prisma.customFieldValue.count({ where: { issueId: issue.id } })).toBe(1);

    // A deleted field can no longer be written or required.
    const res = await s.owner.post(issuesUrl(s.org.id), {
      projectId: p.id,
      title: 'Issue x',
      customFields: { [f.id]: 'v' },
    });
    expect(res.status).toBe(422);

    await s.owner.post(fieldsUrl(s.org.id, `/${f.id}/purge`)).expect(200);
    expect(await prisma.customFieldValue.count({ where: { issueId: issue.id } })).toBe(0);
    expect(await prisma.customFieldDefinition.count({ where: { id: f.id } })).toBe(0);
  });

  it('refuses to purge a field that is not deleted', async () => {
    const s = await setup();
    const f = await makeField(s, { name: 'Customer', type: 'text' });
    const res = await s.owner.post(fieldsUrl(s.org.id, `/${f.id}/purge`));
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('CUSTOM_FIELD_NOT_DELETED');
  });

  it('clears a value when its option is removed', async () => {
    const s = await setup();
    const p = await makeProject(s);
    const f = await makeField(s, { name: 'Area', type: 'single_select', options: ['UI', 'API'] });
    const issue = await makeIssue(s, p.id, { customFields: { [f.id]: f.options[0]!.id } });
    await s.owner
      .patch(fieldsUrl(s.org.id, `/${f.id}`), { options: [{ id: f.options[1]!.id, label: 'API' }] })
      .expect(200);
    expect((await getIssue(s, issue.id)).customValues[f.id]).toBeUndefined();
  });
});

describe('isolation', () => {
  it('does not let another workspace see or use a field', async () => {
    const s = await setup();
    const f = await makeField(s, { name: 'Customer', type: 'text' });
    const other = await signedInClient('other@example.com', 'Otto Other');
    const otherOrg = await createOrg(other, 'Other Co');
    expect((await other.get(fieldsUrl(otherOrg.id)).expect(200)).body.data.fields).toHaveLength(0);
    expect((await other.patch(fieldsUrl(otherOrg.id, `/${f.id}`), { name: 'Hijack' })).status).toBe(
      404,
    );
    expect((await other.delete(fieldsUrl(otherOrg.id, `/${f.id}`))).status).toBe(404);
    // Not a member of the first workspace at all.
    expect((await other.get(fieldsUrl(s.org.id))).status).toBe(404);

    const project = (
      await other.post(`${base(otherOrg.id)}/projects`, { key: 'OTH', name: 'Other' }).expect(201)
    ).body.data.project as { id: string };
    const res = await other.post(issuesUrl(otherOrg.id), {
      projectId: project.id,
      title: 'Issue x',
      customFields: { [f.id]: 'leak' },
    });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe('CUSTOM_FIELD_NOT_AVAILABLE');
  });

  it('rejects a value row that mixes organizations (composite foreign key)', async () => {
    const s = await setup();
    const p = await makeProject(s);
    const f = await makeField(s, { name: 'Customer', type: 'text' });
    const issue = await makeIssue(s, p.id);
    const other = await signedInClient('other@example.com', 'Otto Other');
    const otherOrg = await createOrg(other, 'Other Co');
    await expect(
      prisma.customFieldValue.create({
        data: { organizationId: otherOrg.id, issueId: issue.id, fieldId: f.id, textValue: 'x' },
      }),
    ).rejects.toThrow();
  });
});
