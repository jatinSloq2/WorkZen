import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { IMPORT_MAX_BYTES, IMPORT_MAX_ROWS } from '@work/shared';
import { prisma } from '../src/lib/prisma';
import { purgeExpiredImports } from '../src/modules/csv-import/csv-import.purge';
import { MAX_OPEN_DRAFTS } from '../src/modules/csv-import/csv-import.service';
import { objects } from './fake-storage';
import { makeIssue, privateProject, type Client, type World, world } from './accountability-helpers';
import { activityActions, rawPost, resetDatabase, resetKeepingUsers } from './helpers';

/**
 * Phase 12B-2a: CSV import, upload, mapping and preview. The world has Olive (owner), Adam
 * (admin), Mia (manager of WEB), Lena (team lead), Ann and Bob (employees in WEB), Dan and Vera
 * (viewer). SEC is a private project only Ann, the owner and the admin can open. Nothing here
 * may create an issue, label, member or custom field.
 */

beforeAll(resetDatabase);
beforeEach(async () => {
  await resetKeepingUsers();
  objects.clear();
});

const base = (w: World, projectId: string) => `${w.base}/projects/${projectId}/imports`;

function upload(w: World, who: Client, projectId: string, csv: string | Buffer, name = 'issues.csv', type = 'text/csv') {
  return rawPost(
    who,
    `${base(w, projectId)}?filename=${encodeURIComponent(name)}`,
    Buffer.isBuffer(csv) ? csv : Buffer.from(csv),
    type,
  );
}

async function uploaded(w: World, csv: string, who: Client = w.owner, projectId = w.web.id) {
  const res = await upload(w, who, projectId, csv).expect(201);
  return res.body.data.import as {
    id: string; headers: string[]; delimiter: string; rowCount: number; sampleRows: string[][];
    status: string; mapping: Record<string, unknown> | null; options: Record<string, unknown>;
    preview: { revision: number; totalRows: number; rowsWithErrors: number; rowsWithWarnings: number; canImport: boolean; counts: Record<string, number> } | null;
  };
}

const JIRA = [
  'Summary,Issue key,Issue id,Issue Type,Status,Priority,Assignee,Reporter,Created,Due Date,Labels,Labels,Description,Original Estimate,Parent id',
  'Plan launch,WEB-1,10001,Epic,Open,High,ann@example.com,owner@example.com,05/Jan/25 9:00 AM,20/Jan/25 5:00 PM,alpha,beta,Launch plan,28800,',
  'Build page,WEB-2,10002,Story,In Progress,Medium,bob@example.com,,06/Jan/25 9:00 AM,,alpha,,Page,7200,10001',
  'Broken,WEB-3,10003,Bug,Done,Highest,nobody@example.com,,not a date,,,,,abc,99999',
].join('\n');

async function counts() {
  const [issues, labels, members, fields, history] = await Promise.all([
    prisma.issue.count(),
    prisma.label.count(),
    prisma.organizationMember.count(),
    prisma.customFieldDefinition.count(),
    prisma.issueStatusHistory.count(),
  ]);
  return { issues, labels, members, fields, history };
}

const save = (w: World, who: Client, projectId: string, jobId: string, mapping: object, options: object = {}) =>
  who.put(`${base(w, projectId)}/${jobId}/mapping`, { mapping, options });
const preview = (w: World, who: Client, projectId: string, jobId: string) =>
  who.post(`${base(w, projectId)}/${jobId}/preview`);

describe('a Jira file, end to end', () => {
  it('uploads, maps by preset, checks every row and creates nothing', async () => {
    const w = await world();
    const before = await counts();
    const job = await uploaded(w, JIRA);
    expect(job).toMatchObject({ status: 'uploaded', rowCount: 3, delimiter: 'comma' });
    expect(job.headers[0]).toBe('Summary');
    expect(job.sampleRows).toHaveLength(3);
    expect(objects.has(`orgs/${w.org.id}/imports/${job.id}`)).toBe(true);

    const preset = await w.owner.post(`${base(w, w.web.id)}/${job.id}/preset`, { preset: 'jira' }).expect(200);
    expect(preset.body.data.import).toMatchObject({ status: 'mapped' });
    expect(preset.body.data.import.mapping).toMatchObject({ title: 0, status: 4, labels: [10, 11], estimate: 13, parentRowId: 14, rowId: 2 });
    expect(preset.body.data.import.options).toMatchObject({ dateFormat: 'dmon', estimateUnit: 'seconds', preset: 'jira' });

    const res = await preview(w, w.owner, w.web.id, job.id).expect(200);
    const summary = res.body.data.import.preview;
    expect(summary).toMatchObject({ totalRows: 3, rowsWithErrors: 1, rowsWithWarnings: 2, canImport: false });
    expect(res.body.data.import.status).toBe('previewed');
    expect(summary.statusPlans.map((p: { status: { name: string }; kind: string; landsIn: { name: string } }) => [p.status.name, p.kind, p.landsIn.name])).toEqual([
      ['In Progress', 'steps', 'In Progress'],
      ['Done', 'approval', 'Testing'],
    ]);

    const rows = res.body.data.problems.rows as { row: number; problems: { code: string; severity: string }[] }[];
    expect(rows.map((r) => r.row)).toEqual([2, 3, 4]);
    expect(rows[0]!.problems.map((p) => p.code)).toEqual(['LABEL_UNKNOWN', 'LABEL_UNKNOWN']);
    expect(rows[1]!.problems.map((p) => p.code)).toContain('STATUS_VIA_STEPS');
    expect(rows[2]!.problems.map((p) => p.code)).toEqual(
      expect.arrayContaining(['ASSIGNEE_UNKNOWN', 'DATE_INVALID', 'ESTIMATE_INVALID', 'PARENT_NOT_FOUND', 'STATUS_NEEDS_APPROVAL']),
    );

    // Only errors, then the page for warnings.
    const onlyErrors = await w.owner.get(`${base(w, w.web.id)}/${job.id}/problems?severity=error`).expect(200);
    expect(onlyErrors.body.data.rows.map((r: { row: number }) => r.row)).toEqual([4]);

    expect(await counts()).toEqual(before);
    const actions = await activityActions(w.org.id);
    expect(actions).toEqual(expect.arrayContaining(['import.uploaded', 'import.previewed']));
    const logs = await prisma.activityLog.findMany({ where: { organizationId: w.org.id, action: { startsWith: 'import.' } } });
    const text = JSON.stringify(logs.map((l) => l.metadata));
    expect(text).not.toContain('Plan launch');
    expect(text).not.toContain('example.com');
  });

  it('a new mapping replaces the old check, and a check needs a mapping first', async () => {
    const w = await world();
    const job = await uploaded(w, JIRA);
    await preview(w, w.owner, w.web.id, job.id).expect(422);
    await w.owner.get(`${base(w, w.web.id)}/${job.id}/problems`).expect(409);

    await w.owner.post(`${base(w, w.web.id)}/${job.id}/preset`, { preset: 'jira' }).expect(200);
    const first = (await preview(w, w.owner, w.web.id, job.id).expect(200)).body.data.import.preview;
    expect(first.rowsWithErrors).toBe(1);

    const saved = await save(w, w.owner, w.web.id, job.id, { title: 0 }).expect(200);
    expect(saved.body.data.import).toMatchObject({ status: 'mapped', preview: null });
    await w.owner.get(`${base(w, w.web.id)}/${job.id}/problems`).expect(409);

    const second = (await preview(w, w.owner, w.web.id, job.id).expect(200)).body.data.import.preview;
    expect(second.revision).toBeGreaterThan(first.revision);
    expect(second).toMatchObject({ totalRows: 3, rowsWithErrors: 0, rowsClean: 3, canImport: true });
  });

  it('two checks at the same moment leave one complete summary', async () => {
    const w = await world();
    const job = await uploaded(w, JIRA);
    await w.owner.post(`${base(w, w.web.id)}/${job.id}/preset`, { preset: 'jira' }).expect(200);
    const [a, b] = await Promise.all([
      preview(w, w.owner, w.web.id, job.id),
      preview(w, w.owner, w.web.id, job.id),
    ]);
    expect([a.status, b.status]).toEqual([200, 200]);
    const got = (await w.owner.get(`${base(w, w.web.id)}/${job.id}`).expect(200)).body.data.import;
    expect(got.preview).toMatchObject({ totalRows: 3, rowsWithErrors: 1, rowsWithWarnings: 2 });
    const problems = await w.owner.get(`${base(w, w.web.id)}/${job.id}/problems`).expect(200);
    expect(problems.body.data.total).toBe(3);
  });

  it('refuses a mapping to a column the file does not have, or one column twice', async () => {
    const w = await world();
    const job = await uploaded(w, 'Title,Note\nA task,x\n');
    await save(w, w.owner, w.web.id, job.id, { title: 5 }).expect(422);
    await save(w, w.owner, w.web.id, job.id, { title: 0, description: 0 }).expect(422);
    await save(w, w.owner, w.web.id, job.id, { title: 0, bogus: 1 }).expect(422);
    await save(w, w.owner, w.web.id, job.id, { title: 0, description: 1 }).expect(200);
    await w.owner.post(`${base(w, w.web.id)}/${job.id}/preset`, { preset: 'jira' }).expect(422);
  });
});

describe('what a row may refer to', () => {
  it('finds loops, and a parent in another project only when existing issues are allowed', async () => {
    const w = await world();
    const ops = (await w.owner.post(`${w.base}/projects`, { key: 'OPS', name: 'Ops' }).expect(201)).body.data.project as { id: string };
    const elsewhere = await makeIssue(w, ops.id, { title: 'Lives in OPS' });
    const csv = ['Title,Id,Parent', 'Aa one,1,2', 'Bb two,2,1', `Cc three,3,${elsewhere.key}`].join('\n');
    const job = await uploaded(w, csv);
    await save(w, w.owner, w.web.id, job.id, { title: 0, rowId: 1, parentRowId: 2 }).expect(200);

    const off = (await preview(w, w.owner, w.web.id, job.id).expect(200)).body.data.problems.rows;
    expect(off.map((r: { row: number }) => r.row)).toEqual([2, 3, 4]);
    expect(off[0].problems[0].code).toBe('PARENT_LOOP');
    expect(off[2].problems[0].code).toBe('PARENT_NOT_FOUND');

    await save(w, w.owner, w.web.id, job.id, { title: 0, rowId: 1, parentRowId: 2 }, { existingParents: true }).expect(200);
    const on = (await preview(w, w.owner, w.web.id, job.id).expect(200)).body.data.problems.rows;
    expect(on[2].problems[0]).toMatchObject({ code: 'PARENT_OTHER_PROJECT' });
  });

  it('never resolves an email, label or project of another workspace', async () => {
    const w = await world();
    const otherWorkspaceUser = 'other@example.com';
    await prisma.label.create({ data: { organizationId: w.otherOrg.id, name: 'secret-label', color: '#94A3B8' } });
    const job = await uploaded(w, `Title,Who,Labels\nA task,${otherWorkspaceUser},secret-label\n`);
    await save(w, w.owner, w.web.id, job.id, { title: 0, assignee: 1, labels: [2] }, { createMissingLabels: false }).expect(200);
    const res = (await preview(w, w.owner, w.web.id, job.id).expect(200)).body.data.problems.rows[0].problems;
    expect(res.map((p: { code: string }) => p.code)).toEqual(['ASSIGNEE_UNKNOWN', 'LABEL_UNKNOWN']);
    expect(await prisma.label.count({ where: { organizationId: w.org.id } })).toBe(0);
  });

  it('checks assignees against a private project', async () => {
    const w = await world();
    const sec = await privateProject(w);
    const csv = 'Title,Who\nFor Ann,ann@example.com\nFor Bob,bob@example.com\nFor Vera,viewer@example.com\n';
    const job = await uploaded(w, csv, w.owner, sec.id);
    await save(w, w.owner, sec.id, job.id, { title: 0, assignee: 1 }).expect(200);
    const rows = (await preview(w, w.owner, sec.id, job.id).expect(200)).body.data.problems.rows;
    expect(rows.map((r: { row: number; problems: { code: string }[] }) => [r.row, r.problems[0]!.code])).toEqual([
      [3, 'ASSIGNEE_CANNOT_SEE_PROJECT'],
      [4, 'ASSIGNEE_READ_ONLY'],
    ]);
  });

  it('gives a manager one general message instead of confirming who is in the workspace', async () => {
    const w = await world();
    const job = await uploaded(w, 'Title,Who\nA task,nobody@example.com\nB task,viewer@example.com\n', w.manager.client);
    await save(w, w.manager.client, w.web.id, job.id, { title: 0, assignee: 1 }).expect(200);
    const rows = (await preview(w, w.manager.client, w.web.id, job.id).expect(200)).body.data.problems.rows;
    expect(rows[0].problems[0].code).toBe('ASSIGNEE_UNAVAILABLE');
    expect(rows[1].problems[0].code).toBe('ASSIGNEE_UNAVAILABLE');
    expect(rows[1].problems[0].message).not.toContain('Vera');
  });

  it('reports a label it would create, only for people who may create labels, and creates none', async () => {
    const w = await world();
    const csv = 'Title,Labels\nA task,fresh\n';
    const job = await uploaded(w, csv);
    await save(w, w.owner, w.web.id, job.id, { title: 0, labels: [1] }, { createMissingLabels: true }).expect(200);
    const res = await preview(w, w.owner, w.web.id, job.id).expect(200);
    expect(res.body.data.import.preview).toMatchObject({ labelsToCreate: ['fresh'], rowsClean: 1 });
    expect(await prisma.label.count()).toBe(0);
  });
});

describe('who may import', () => {
  it('lets the owner, an admin and the manager of the project', async () => {
    const w = await world();
    for (const who of [w.owner, w.admin.client, w.manager.client]) {
      await upload(w, who, w.web.id, 'Title\nA task\n').expect(201);
    }
  });

  it('refuses a manager outside their own project, and everyone below manager', async () => {
    const w = await world();
    const ops = (await w.owner.post(`${w.base}/projects`, { key: 'OPS', name: 'Ops' }).expect(201)).body.data.project as { id: string };
    await upload(w, w.manager.client, ops.id, 'Title\nA task\n').expect(403);
    for (const who of [w.lead, w.ann, w.dan, w.viewer]) {
      await upload(w, who.client, w.web.id, 'Title\nA task\n').expect(403);
    }
    const job = await uploaded(w, 'Title\nA task\n');
    for (const who of [w.lead, w.ann, w.viewer]) {
      await who.client.get(`${base(w, w.web.id)}/${job.id}`).expect(403);
      await who.client.post(`${base(w, w.web.id)}/${job.id}/preview`).expect(403);
      await who.client.delete(`${base(w, w.web.id)}/${job.id}`).expect(403);
    }
    await w.manager.client.get(`${base(w, ops.id)}/${job.id}`).expect(403);
  });

  it('answers 404 for a private project the person cannot open', async () => {
    const w = await world();
    const sec = await privateProject(w);
    await upload(w, w.manager.client, sec.id, 'Title\nA task\n').expect(404);
    await upload(w, w.owner, sec.id, 'Title\nA task\n').expect(201);
    await upload(w, w.owner, '00000000-0000-4000-8000-000000000000', 'Title\nA task\n').expect(404);
    await upload(w, w.owner, 'not-an-id', 'Title\nA task\n').expect(404);
  });

  it('keeps one workspace out of another, and one project out of another', async () => {
    const w = await world();
    const job = await uploaded(w, 'Title\nA task\n');
    // A stranger to the workspace.
    await w.other.get(`${base(w, w.web.id)}/${job.id}`).expect(404);
    await upload(w, w.other, w.web.id, 'Title\nA task\n').expect(404);
    // Their own workspace and project, with this job's id.
    const theirs = (await w.other.post(`/organizations/${w.otherOrg.id}/projects`, { key: 'ZED', name: 'Zed' }).expect(201)).body.data.project as { id: string };
    const url = `/organizations/${w.otherOrg.id}/projects/${theirs.id}/imports/${job.id}`;
    await w.other.get(url).expect(404);
    await w.other.put(`${url}/mapping`, { mapping: { title: 0 }, options: {} }).expect(404);
    await w.other.post(`${url}/preview`).expect(404);
    await w.other.delete(url).expect(404);
    // Our job under another of our projects.
    const ops = (await w.owner.post(`${w.base}/projects`, { key: 'OPS', name: 'Ops' }).expect(201)).body.data.project as { id: string };
    await w.owner.get(`${base(w, ops.id)}/${job.id}`).expect(404);
    await w.owner.get(`${base(w, w.web.id)}/${job.id}`).expect(200);
  });

  it('refuses an archived project', async () => {
    const w = await world();
    const job = await uploaded(w, 'Title\nA task\n');
    await w.owner.post(`${w.base}/projects/${w.web.id}/archive`).expect(200);
    await upload(w, w.owner, w.web.id, 'Title\nA task\n').expect(409);
    await save(w, w.owner, w.web.id, job.id, { title: 0 }).expect(409);
  });
});

describe('refusing a bad upload', () => {
  it('refuses a wrong type or extension from the headers alone', async () => {
    const w = await world();
    const before = objects.size;
    await upload(w, w.owner, w.web.id, 'Title\nA task\n', 'issues.csv', 'image/png').expect(415);
    await upload(w, w.owner, w.web.id, 'Title\nA task\n', 'issues.exe').expect(415);
    await upload(w, w.owner, w.web.id, 'Title\nA task\n', 'issues').expect(415);
    await upload(w, w.owner, w.web.id, 'Title\nA task\n', 'issues.csv', 'application/octet-stream').expect(415);
    expect(objects.size).toBe(before);
  });

  it('refuses a file over 5 MB', async () => {
    const w = await world();
    const before = objects.size;
    const big = Buffer.alloc(IMPORT_MAX_BYTES + 1, 0x61);
    await upload(w, w.owner, w.web.id, big).expect(413);
    expect(objects.size).toBe(before);
    expect(await prisma.importJob.count()).toBe(0);
  });

  it('refuses UTF-16, binary files, too many rows, and leaves nothing behind', async () => {
    const w = await world();
    const before = objects.size;
    const utf16 = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('Title\nA task\n', 'utf16le')]);
    expect((await upload(w, w.owner, w.web.id, utf16).expect(422)).body.code).toBe('FILE_UTF16');
    const zip = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x00, 0x00]);
    expect((await upload(w, w.owner, w.web.id, zip).expect(422)).body.code).toBe('FILE_BINARY');
    const many = `Title\n${'row\n'.repeat(IMPORT_MAX_ROWS + 1)}`;
    expect((await upload(w, w.owner, w.web.id, many).expect(422)).body.code).toBe('FILE_TOO_MANY_ROWS');
    expect(objects.size).toBe(before);
    expect(await prisma.importJob.count()).toBe(0);
  });

  it('limits the drafts one person keeps open', async () => {
    const w = await world();
    for (let i = 0; i < MAX_OPEN_DRAFTS; i += 1) await upload(w, w.owner, w.web.id, 'Title\nA task\n').expect(201);
    expect((await upload(w, w.owner, w.web.id, 'Title\nA task\n').expect(409)).body.code).toBe('TOO_MANY_IMPORTS');
  });
});

describe('drafts end', () => {
  it('deletes a draft with its file', async () => {
    const w = await world();
    const job = await uploaded(w, 'Title\nA task\n');
    const key = `orgs/${w.org.id}/imports/${job.id}`;
    expect(objects.has(key)).toBe(true);
    await w.owner.delete(`${base(w, w.web.id)}/${job.id}`).expect(200);
    expect(objects.has(key)).toBe(false);
    await w.owner.get(`${base(w, w.web.id)}/${job.id}`).expect(404);
    await w.owner.delete(`${base(w, w.web.id)}/${job.id}`).expect(404);
  });

  it('expires unconfirmed drafts after 24 hours, removes their files, and can run again', async () => {
    const w = await world();
    const old = await uploaded(w, 'Title\nA task\n');
    const fresh = await uploaded(w, 'Title\nB task\n');
    const key = `orgs/${w.org.id}/imports/${old.id}`;
    await prisma.importJob.update({ where: { id: old.id }, data: { expiresAt: new Date(Date.now() - 1000) } });

    expect(await purgeExpiredImports()).toEqual({ expired: 1 });
    expect(objects.has(key)).toBe(false);
    const row = await prisma.importJob.findUniqueOrThrow({ where: { id: old.id } });
    expect(row).toMatchObject({ status: 'expired', storageKey: null });
    expect(await purgeExpiredImports()).toEqual({ expired: 0 });

    expect((await w.owner.get(`${base(w, w.web.id)}/${old.id}`).expect(410)).body.code).toBe('IMPORT_EXPIRED');
    await save(w, w.owner, w.web.id, old.id, { title: 0 }).expect(410);
    await w.owner.get(`${base(w, w.web.id)}/${fresh.id}`).expect(200);
    expect(objects.has(`orgs/${w.org.id}/imports/${fresh.id}`)).toBe(true);
  });

  it('treats a draft past its time as expired even before the job has run', async () => {
    const w = await world();
    const job = await uploaded(w, 'Title\nA task\n');
    await prisma.importJob.update({ where: { id: job.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    await w.owner.get(`${base(w, w.web.id)}/${job.id}`).expect(410);
    await preview(w, w.owner, w.web.id, job.id).expect(410);
  });
});
