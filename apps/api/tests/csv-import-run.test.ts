import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { IMPORT_HEARTBEAT_STALE_MS } from '@work/shared';
import { prisma } from '../src/lib/prisma';
import { purgeImportResults } from '../src/modules/csv-import/csv-import.results-purge';
import { runImport, type RunHooks } from '../src/modules/csv-import/csv-import.run';
import { sweepImports } from '../src/jobs/csv-import-run';
import { importRunJobs } from './fake-queues';
import { objects } from './fake-storage';
import { privateProject, type Client, type World, world } from './accountability-helpers';
import { openRules, rawPost, resetDatabase, resetKeepingUsers } from './helpers';

/**
 * Phase 12B-2b: confirm, run, status walking, resume, report. The worker logic is called directly
 * (`runImport`), the way the BullMQ job does. The world is the one of csv-import.test.ts.
 */

beforeAll(resetDatabase);
beforeEach(async () => {
  await resetKeepingUsers();
  objects.clear();
  importRunJobs.length = 0;
});

const base = (w: World, projectId: string) => `${w.base}/projects/${projectId}/imports`;
const HEAD = 'Summary,Status,Priority,Assignee,Reporter,Labels,Description,Row id,Parent id';
const MAPPING = { title: 0, status: 1, priority: 2, assignee: 3, reporter: 4, labels: [5], description: 6, rowId: 7, parentRowId: 8 };
const OPTIONS = { labelSeparator: 'pipe', createMissingLabels: true };
const row = (c: Partial<Record<'t' | 's' | 'p' | 'a' | 'r' | 'l' | 'd' | 'id' | 'parent', string>>) =>
  [c.t ?? 'Task', c.s ?? '', c.p ?? '', c.a ?? '', c.r ?? '', c.l ?? '', c.d ?? '', c.id ?? '', c.parent ?? ''].join(',');
const csvOf = (...rows: string[]) => [HEAD, ...rows].join('\n');

type Job = { id: string; status: string; run: { status: string; created: number; failed: number; skipped: number; warned: number; processed: number; reportAvailable: boolean; failureReason: string | null; recent: { row: number; message: string }[] } | null };

async function previewed(
  w: World,
  csv: string,
  opts: { who?: Client; projectId?: string; mapping?: object; options?: object } = {},
) {
  const who = opts.who ?? w.owner;
  const projectId = opts.projectId ?? w.web.id;
  const up = await rawPost(who, `${base(w, projectId)}?filename=issues.csv`, Buffer.from(csv), 'text/csv').expect(201);
  const id = up.body.data.import.id as string;
  await who.put(`${base(w, projectId)}/${id}/mapping`, { mapping: opts.mapping ?? MAPPING, options: opts.options ?? OPTIONS }).expect(200);
  const pv = await who.post(`${base(w, projectId)}/${id}/preview`).expect(200);
  return { id, projectId, who, summary: pv.body.data.import.preview as { canImport: boolean; rowsWithErrors: number } };
}
const confirmUrl = (w: World, p: { id: string; projectId: string }) => `${base(w, p.projectId)}/${p.id}/confirm`;

/** Previews, confirms (expects 202) and returns the id. */
async function confirmed(w: World, csv: string, opts: Parameters<typeof previewed>[2] = {}) {
  const p = await previewed(w, csv, opts);
  expect(p.summary.canImport).toBe(true);
  await p.who.post(confirmUrl(w, p)).expect(202);
  return p;
}
const getJob = async (w: World, p: { id: string; projectId: string; who: Client }) =>
  (await p.who.get(`${base(w, p.projectId)}/${p.id}`).expect(200)).body.data.import as Job;
const issuesOf = (w: World) => prisma.issue.findMany({ where: { organizationId: w.org.id }, orderBy: { number: 'asc' }, include: { status: true } });
const rowsOf = (jobId: string) => prisma.importRow.findMany({ where: { jobId }, orderBy: { rowNumber: 'asc' } });
const crash = (at: number): RunHooks['afterRow'] => (n) => {
  if (n === at) throw Object.assign(new Error('worker died'), { name: 'SimulatedCrash' });
};

describe('confirm', () => {
  it('needs a check without blocking problems, and a mapping that has not changed since', async () => {
    const w = await world();
    const unchecked = await rawPost(w.owner, `${base(w, w.web.id)}?filename=a.csv`, Buffer.from(csvOf(row({}))), 'text/csv').expect(201);
    const uid = unchecked.body.data.import.id as string;
    await w.owner.post(`${base(w, w.web.id)}/${uid}/confirm`).expect(409);

    const bad = await previewed(w, csvOf(row({ p: 'whenever' })));
    expect(bad.summary.canImport).toBe(false);
    expect((await bad.who.post(confirmUrl(w, bad)).expect(422)).body.code).toBe('IMPORT_HAS_ERRORS');

    const ok = await previewed(w, csvOf(row({})));
    await prisma.importJob.update({ where: { id: ok.id }, data: { revision: { increment: 1 } } });
    expect((await ok.who.post(confirmUrl(w, ok)).expect(409)).body.code).toBe('IMPORT_CHANGED');
    expect(await prisma.issue.count()).toBe(0);
  });

  it('two confirmations at once make one run', async () => {
    const w = await world();
    const p = await previewed(w, csvOf(row({}), row({ t: 'Two' })));
    const res = await Promise.all([p.who.post(confirmUrl(w, p)), p.who.post(confirmUrl(w, p))]);
    expect(res.map((r) => r.status).sort()).toEqual([202, 409]);
    expect(importRunJobs).toEqual([p.id]);
    expect(await prisma.activityLog.count({ where: { organizationId: w.org.id, action: 'import.started' } })).toBe(1);
    expect((await prisma.importJob.findUniqueOrThrow({ where: { id: p.id } })).status).toBe('queued');
    // A confirmed job is no longer a draft.
    await p.who.put(`${base(w, p.projectId)}/${p.id}/mapping`, { mapping: MAPPING, options: OPTIONS }).expect(409);
  });

  it('answers 404 to strangers and other workspaces, 403 to people who may not import', async () => {
    const w = await world();
    const p = await previewed(w, csvOf(row({})));
    await w.other.post(confirmUrl(w, p)).expect(404);
    await w.other.get(`${base(w, p.projectId)}/${p.id}/progress`).expect(404);
    const mine = await w.other.post(`/organizations/${w.otherOrg.id}/projects`, { key: 'OTH', name: 'Other' }).expect(201);
    await w.other.post(`/organizations/${w.otherOrg.id}/projects/${mine.body.data.project.id}/imports/${p.id}/confirm`).expect(404);
    await w.ann.client.post(confirmUrl(w, p)).expect(403);
    await w.viewer.client.post(confirmUrl(w, p)).expect(403);
    const sec = await privateProject(w);
    await w.bob.client.post(`${base(w, sec.id)}/${p.id}/confirm`).expect(403);
    await w.manager.client.post(`${base(w, sec.id)}/${p.id}/confirm`).expect(404);
    expect(importRunJobs).toHaveLength(0);
    // A manager runs only the projects they manage.
    await w.manager.client.post(confirmUrl(w, p)).expect(202);
  });
});

describe('the run', () => {
  it('creates parents before children, even when the file lists the child first', async () => {
    const w = await world();
    const p = await confirmed(w, csvOf(row({ t: 'Child', id: 'c', parent: 'p' }), row({ t: 'Parent', id: 'p' }), row({ t: 'Grandchild', id: 'g', parent: 'c' })));
    expect((await runImport(p.id)).result).toBe('done');
    const issues = await issuesOf(w);
    expect(issues.map((i) => [i.number, i.title])).toEqual([[1, 'Parent'], [2, 'Child'], [3, 'Grandchild']]);
    expect(issues[1]!.parentId).toBe(issues[0]!.id);
    expect(issues[2]!.parentId).toBe(issues[1]!.id);
    expect((await getJob(w, p)).status).toBe('completed');
  });

  it('records a bad row, skips its children as "parent failed", and goes on with the rest', async () => {
    const w = await world();
    const p = await confirmed(w, csvOf(row({ t: 'Parent', id: 'p', a: 'ann@example.com' }), row({ t: 'Child', parent: 'p' }), row({ t: 'Fine' })));
    // The data changes between the check and the run.
    await prisma.organizationMember.delete({ where: { id: w.ann.membershipId } });
    await runImport(p.id);
    const rows = await rowsOf(p.id);
    expect(rows.map((r) => r.state)).toEqual(['failed', 'skipped', 'created']);
    expect(rows[1]!.errorText).toBe('parent failed');
    expect(rows[0]!.errorText).toContain('ann@example.com');
    expect((await issuesOf(w)).map((i) => i.title)).toEqual(['Fine']);
    const job = await getJob(w, p);
    expect(job).toMatchObject({ status: 'completed_with_errors' });
    expect(job.run).toMatchObject({ created: 1, failed: 1, skipped: 1, processed: 3 });
  });

  it('resolves people by email, defaults the reporter to the importer, and keeps the importer as the actor', async () => {
    const w = await world();
    const p = await confirmed(w, csvOf(row({ t: 'Task A', a: 'bob@example.com', r: 'ann@example.com' }), row({ t: 'Task B' })));
    await runImport(p.id);
    const [a, b] = await issuesOf(w);
    expect(a!.assigneeId).toBe(w.bob.membershipId);
    expect(a!.reporterId).toBe(w.ann.membershipId);
    const owner = await prisma.organizationMember.findFirstOrThrow({ where: { organizationId: w.org.id, role: 'owner' } });
    expect(b!.reporterId).toBe(owner.id);
    const history = await prisma.issueStatusHistory.findMany({ where: { issueId: a!.id } });
    expect(history).toHaveLength(1);
    expect(history[0]!.actorId).toBe(owner.userId);
    // The assignment event names the importer, not the reporter.
    const events = await prisma.outboxEvent.findMany({ where: { organizationId: w.org.id, type: 'issue.assigned' } });
    expect(events).toHaveLength(1);
    expect(JSON.stringify(events[0]!.payload)).toContain(owner.id);
  });

  it('a person who lost access to a private project fails only their row', async () => {
    const w = await world();
    const sec = await privateProject(w);
    const p = await confirmed(w, csvOf(row({ t: 'For Ann', a: 'ann@example.com' }), row({ t: 'For nobody' })), { projectId: sec.id });
    await prisma.projectMember.deleteMany({ where: { projectId: sec.id, memberId: w.ann.membershipId } });
    await runImport(p.id);
    expect((await rowsOf(p.id)).map((r) => r.state)).toEqual(['failed', 'created']);
  });

  it('creates a missing label once per job when allowed, and none when the option is off', async () => {
    const w = await world();
    const on = await confirmed(w, csvOf(row({ t: 'Task A', l: 'Fresh' }), row({ t: 'Task B', l: 'fresh|Other' })));
    await runImport(on.id);
    const labels = await prisma.label.findMany({ where: { organizationId: w.org.id }, orderBy: { name: 'asc' } });
    expect(labels.map((l) => l.name)).toEqual(['Fresh', 'Other']);
    expect(await prisma.activityLog.count({ where: { organizationId: w.org.id, action: 'label.created' } })).toBe(2);
    const links = await prisma.issueLabel.count({ where: { organizationId: w.org.id } });
    expect(links).toBe(3);

    const off = await confirmed(w, csvOf(row({ t: 'Task C', l: 'Never' })), { options: { labelSeparator: 'pipe', createMissingLabels: false } });
    await runImport(off.id);
    expect(await prisma.label.count({ where: { organizationId: w.org.id, name: 'Never' } })).toBe(0);
    const warned = (await rowsOf(off.id))[0]!;
    expect(warned).toMatchObject({ state: 'created', warned: true });
    // Every role that may import may also manage labels, so "without permission" cannot be asked
    // through the API; the run still checks it (see ensureLabel).
  });

  it('writes custom field values, and fails the job when a required field appears after the check', async () => {
    const w = await world();
    await w.owner.post(`${w.base}/custom-fields`, { name: 'Customer', type: 'text', required: true }).expect(201);
    const csv = `${HEAD},Customer\n${row({ t: 'Task A' })},Acme\n${row({ t: 'Task B' })},Beta`;
    const mapping = { ...MAPPING, customFields: [{ name: 'Customer', column: 9 }] };
    const p = await confirmed(w, csv, { mapping });
    await runImport(p.id);
    expect(await prisma.customFieldValue.count({ where: { organizationId: w.org.id } })).toBe(2);

    const q = await confirmed(w, csv, { mapping });
    await w.owner.post(`${w.base}/custom-fields`, { name: 'Region', type: 'text', required: true }).expect(201);
    const stats = await runImport(q.id);
    expect(stats.result).toBe('failed');
    expect((await getJob(w, q)).run!.failureReason).toContain('mapping no longer fits');
    expect(await prisma.issue.count({ where: { organizationId: w.org.id } })).toBe(2);
  });

  it('stores the description as plain text, never as markup the screen would run', async () => {
    const w = await world();
    const text = '<img src=x onerror=alert(1)> & more';
    const p = await confirmed(w, csvOf(row({ d: `"${text}"` })));
    await runImport(p.id);
    const issue = (await issuesOf(w))[0]!;
    // Issue descriptions are a plain text column here; the web screen renders them as text.
    expect(issue.description).toBe(text);
    const detail = await w.owner.get(`${w.base}/issues/${issue.id}`).expect(200);
    expect(typeof detail.body.data.issue.description).toBe('string');
  });

  it('matches a normal create: key sequence, history and outbox rows', async () => {
    const w = await world();
    const plain = await w.owner.post(`${w.base}/issues`, { projectId: w.web.id, title: 'Plain', assigneeId: w.bob.membershipId }).expect(201);
    const p = await confirmed(w, csvOf(row({ t: 'Imported', a: 'bob@example.com' })));
    await runImport(p.id);
    const [a, b] = await issuesOf(w);
    expect([a!.number, b!.number]).toEqual([1, 2]);
    const shape = async (id: string) => ({
      history: (await prisma.issueStatusHistory.findMany({ where: { issueId: id } })).map((h) => [h.fromStatusId, h.toStatusId]),
      actions: (await prisma.activityLog.findMany({ where: { resourceId: id }, orderBy: { createdAt: 'asc' } })).map((l) => l.action),
      assigned: await prisma.outboxEvent.count({ where: { organizationId: w.org.id, payload: { path: '$.issueId', equals: id } } }),
    });
    expect(await shape(b!.id)).toEqual(await shape(plain.body.data.issue.id));
  });
});

describe('status walking', () => {
  it('walks single valid steps, and stops one step before Done when review is required', async () => {
    const w = await world();
    const p = await confirmed(w, csvOf(row({ t: 'Moving', s: 'In Progress' }), row({ t: 'Finished', s: 'Done' })));
    await runImport(p.id);
    const [a, b] = await issuesOf(w);
    expect(a!.status.name).toBe('In Progress');
    const hist = await prisma.issueStatusHistory.findMany({ where: { issueId: a!.id }, orderBy: { createdAt: 'asc' } });
    expect(hist.length).toBeGreaterThanOrEqual(2); // created, then the single moves
    expect(b!.status.category).not.toBe('done');
    const rows = await rowsOf(p.id);
    expect(rows[1]!.warned).toBe(true);
    expect(JSON.stringify(rows[1]!.warnings)).toContain('approval');
  });

  it('reaches Done at once when the project does not require review', async () => {
    const w = await world();
    await openRules(w.org.id);
    const p = await confirmed(w, csvOf(row({ s: 'Done' })));
    await runImport(p.id);
    expect((await issuesOf(w))[0]!.status.category).toBe('done');
  });

  it('keeps the issue in the nearest status and warns when a step is refused', async () => {
    const w = await world();
    await openRules(w.org.id);
    const p = await confirmed(w, csvOf(row({ s: 'Done' })));
    // Review becomes required after the plan was made, before the last step.
    await runImport(p.id, {
      beforeWalk: async () => {
        await prisma.project.update({ where: { id: w.web.id }, data: { reviewRequired: true } });
      },
    });
    const issue = (await issuesOf(w))[0]!;
    expect(issue.status.category).not.toBe('done');
    const r = (await rowsOf(p.id))[0]!;
    expect(r.state).toBe('created');
    expect(JSON.stringify(r.warnings)).toContain('Could not move');
    expect((await getJob(w, p)).status).toBe('completed');
  });
});

describe('resume and workers', () => {
  const six = csvOf(...[1, 2, 3, 4, 5, 6].map((n) => row({ t: `Row ${n}` })));

  it('finishes the remaining rows after a crash and creates no duplicates', async () => {
    const w = await world();
    const p = await confirmed(w, six);
    await expect(runImport(p.id, { batchSize: 2, afterRow: crash(3) })).rejects.toThrow('worker died');
    expect(await prisma.issue.count()).toBe(3);
    expect((await prisma.importJob.findUniqueOrThrow({ where: { id: p.id } })).status).toBe('running');

    // The first worker is not dead long enough yet: nothing is taken over.
    expect((await runImport(p.id)).result).toBe('skipped');
    await prisma.importJob.update({ where: { id: p.id }, data: { heartbeatAt: new Date(Date.now() - IMPORT_HEARTBEAT_STALE_MS - 1000) } });
    expect((await runImport(p.id, { batchSize: 2 })).result).toBe('done');
    const issues = await issuesOf(w);
    expect(issues.map((i) => i.title)).toEqual([1, 2, 3, 4, 5, 6].map((n) => `Row ${n}`));
    expect(issues.map((i) => i.number)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(await prisma.importRow.count({ where: { jobId: p.id, state: 'created', issueId: { not: null } } })).toBe(6);
    expect((await getJob(w, p)).status).toBe('completed');
  });

  it('the sweep hands stuck jobs back to the queue; two workers never process one job twice', async () => {
    const w = await world();
    const p = await confirmed(w, six);
    await prisma.importJob.update({ where: { id: p.id }, data: { confirmedAt: new Date(Date.now() - 5 * 60_000) } });
    importRunJobs.length = 0;
    expect(await sweepImports()).toBe(1);
    expect(importRunJobs).toEqual([p.id]);
    const results = await Promise.all([runImport(p.id), runImport(p.id)]);
    expect(results.map((r) => r.result).sort()).toEqual(['done', 'skipped']);
    expect(await prisma.issue.count()).toBe(6);
  });

  it('fails with a reason when the importer loses permission mid-run, and keeps what was created', async () => {
    const w = await world();
    const p = await confirmed(w, six, { who: w.manager.client });
    const stats = await runImport(p.id, {
      batchSize: 1,
      afterRow: async (n) => {
        if (n === 2) await prisma.organizationMember.update({ where: { id: w.manager.membershipId }, data: { role: 'employee' } });
      },
    });
    expect(stats.result).toBe('failed');
    expect(await prisma.issue.count()).toBe(2);
    const job = await getJob(w, { ...p, who: w.owner });
    expect(job.status).toBe('failed');
    expect(job.run!.failureReason).toContain('no longer has permission');
    expect(await prisma.activityLog.count({ where: { organizationId: w.org.id, action: 'import.failed' } })).toBe(1);
  });

  it('fails when the project is archived mid-run', async () => {
    const w = await world();
    const p = await confirmed(w, six);
    const stats = await runImport(p.id, {
      batchSize: 1,
      afterRow: async (n) => {
        if (n === 1) await prisma.project.update({ where: { id: w.web.id }, data: { archivedAt: new Date() } });
      },
    });
    expect(stats.result).toBe('failed');
    expect((await getJob(w, p)).run!.failureReason).toContain('archived');
  });
});

describe('cancel', () => {
  it('cancels a queued job at once', async () => {
    const w = await world();
    const p = await confirmed(w, csvOf(row({})));
    await p.who.post(`${base(w, p.projectId)}/${p.id}/cancel`).expect(200);
    expect((await getJob(w, p)).status).toBe('canceled');
    expect((await runImport(p.id)).result).toBe('skipped');
    expect(await prisma.issue.count()).toBe(0);
    await p.who.post(`${base(w, p.projectId)}/${p.id}/cancel`).expect(409);
  });

  it('stops a running job after the current row and keeps the created issues', async () => {
    const w = await world();
    const p = await confirmed(w, csvOf(...[1, 2, 3, 4].map((n) => row({ t: `Row ${n}` }))));
    const stats = await runImport(p.id, {
      batchSize: 10,
      afterRow: async (n) => {
        if (n === 2) await p.who.post(`${base(w, p.projectId)}/${p.id}/cancel`).expect(200);
      },
    });
    expect(stats.result).toBe('canceled');
    expect(await prisma.issue.count()).toBe(2);
    expect((await getJob(w, p)).status).toBe('canceled');
    expect(await prisma.activityLog.count({ where: { organizationId: w.org.id, action: 'import.canceled' } })).toBe(1);
  });
});

describe('the failed-rows report', () => {
  async function failedRun(w: World) {
    const p = await confirmed(w, csvOf(row({ t: '=1+1', a: 'ann@example.com' }), row({ t: 'Fine' })));
    await prisma.organizationMember.delete({ where: { id: w.ann.membershipId } });
    await runImport(p.id);
    return p;
  }

  it('lists failed and warned rows with the original cells, formula safe, behind a signed link', async () => {
    const w = await world();
    const p = await failedRun(w);
    const job = await getJob(w, p);
    expect(job.run).toMatchObject({ reportAvailable: true, failed: 1 });
    const link = await p.who.get(`${base(w, p.projectId)}/${p.id}/report`).expect(200);
    expect(link.body.data.url).toContain('expires=');
    const key = `orgs/${w.org.id}/import-reports/${p.id}`;
    const text = objects.get(key)!.body.toString('utf8');
    expect(text).toContain('Row,Result,Problem,Summary');
    expect(text).toContain("'=1+1");
    expect(text).not.toMatch(/(^|,)=1\+1/m);
    expect(text).toContain('ann@example.com');
    expect(text).not.toContain('Fine');
    expect(await prisma.activityLog.count({ where: { organizationId: w.org.id, action: 'import.report_downloaded' } })).toBe(1);
    await w.other.get(`${base(w, p.projectId)}/${p.id}/report`).expect(404);
  });

  it('is removed with the stored file 7 days after the end, and removing twice is harmless', async () => {
    const w = await world();
    const p = await failedRun(w);
    const key = `orgs/${w.org.id}/import-reports/${p.id}`;
    const fileKey = `orgs/${w.org.id}/imports/${p.id}`;
    expect((await purgeImportResults(new Date(Date.now() + 6 * 86_400_000))).purged).toBe(0);
    expect(objects.has(key) && objects.has(fileKey)).toBe(true);
    expect((await purgeImportResults(new Date(Date.now() + 8 * 86_400_000))).purged).toBe(1);
    expect(objects.has(key) || objects.has(fileKey)).toBe(false);
    expect((await purgeImportResults(new Date(Date.now() + 9 * 86_400_000))).purged).toBe(0);
    await p.who.get(`${base(w, p.projectId)}/${p.id}/report`).expect(410);
    const job = await getJob(w, p);
    expect(job.run).toMatchObject({ expired: true, reportAvailable: false });
    expect((await rowsOf(p.id)).every((r) => r.errorText === null)).toBe(true);
  });

  it('tells the person who confirmed how it ended, and logs counts only', async () => {
    const w = await world();
    await failedRun(w);
    const events = await prisma.outboxEvent.findMany({ where: { organizationId: w.org.id, type: 'import.finished' } });
    expect(events).toHaveLength(1);
    expect(events[0]!.payload).toMatchObject({ outcome: 'completed_with_errors', created: 1, failed: 1 });
    const logs = await prisma.activityLog.findMany({ where: { organizationId: w.org.id, action: { in: ['import.started', 'import.completed'] } } });
    const text = JSON.stringify(logs.map((l) => l.metadata));
    expect(text).not.toContain('1+1');
    expect(text).not.toContain('example.com');
    expect(logs.map((l) => l.action)).toEqual(['import.started', 'import.completed']);
  });
});

describe('size', () => {
  it.skipIf(process.env.SKIP_SLOW === '1')('imports 5,000 rows in batches, never more than one batch of rows at a time', async () => {
    const w = await world();
    const csv = csvOf(...Array.from({ length: 5000 }, (_, i) => row({ t: `Bulk ${i + 1}` })));
    const p = await confirmed(w, csv);
    const stats = await runImport(p.id);
    expect(stats.result).toBe('done');
    expect(stats.rowsProcessed).toBe(5000);
    expect(stats.batches).toBe(20);
    expect(stats.maxBatchRows).toBeLessThanOrEqual(250);
    // Progress is written once per batch, not once per row.
    expect(stats.progressWrites).toBe(20);
    expect(await prisma.issue.count({ where: { organizationId: w.org.id } })).toBe(5000);
    expect((await getJob(w, p)).run).toMatchObject({ created: 5000, processed: 5000 });
  }, 900_000);
});
