import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DATA_EXPORT_KEEP_DAYS } from '@work/shared';
import { handleOutboxEvent } from '../src/jobs/outbox';
import { failDataExport, purgeDataExports, runDataExport } from '../src/jobs/data-exports';
import { prisma } from '../src/lib/prisma';
import { privateProject, world, type Client, type World } from './accountability-helpers';
import { exportsUrl } from './export-helpers';
import { dataExportJobs, outboxJobs } from './fake-queues';
import { failures, objects, removed } from './fake-storage';
import { client, resetDatabase, resetKeepingUsers } from './helpers';

/**
 * Phase 12B-3: the owner's data export, the API and the background jobs around it. What is IN the
 * ZIP is in workspace-export-zip.test.ts. Who is who (see `world`): Olive owns the workspace, Adam
 * is an admin, Mia a manager, Lena a team lead, Ann and Bob employees, Vera a viewer, and Otto
 * owns another workspace and is a stranger here.
 */

beforeAll(resetDatabase);
beforeEach(async () => {
  await resetKeepingUsers();
  dataExportJobs.length = 0;
  objects.clear();
  removed.length = 0;
});
afterEach(() => {
  failures.put = null;
});

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const ask = (w: World, who: Client = w.owner) => who.post(exportsUrl(w));
const idOf = (res: { body: { data: { export: { id: string } } } }) => res.body.data.export.id;
/** Asks and builds, as the worker would. */
async function askAndBuild(w: World) {
  const res = await ask(w);
  expect(res.status).toBe(202);
  const id = idOf(res);
  expect(await runDataExport(id)).toBe('done');
  return id;
}
/** Runs the worker side over the outbox rows the API and the jobs handed to the queue. */
async function drain() {
  for (const id of outboxJobs.splice(0)) await handleOutboxEvent(id);
}
const linkExpiry = (url: string) => Number(new URL(url).searchParams.get('expires'));

describe('who may use it', () => {
  it('is for the owner only: everyone else is refused and a stranger gets 404', async () => {
    const w = await world();
    const id = idOf(await ask(w));
    const people = [w.admin, w.manager, w.lead, w.ann, w.bob, w.viewer];
    for (const who of people) {
      expect((await who.client.get(exportsUrl(w))).status).toBe(403);
      expect((await ask(w, who.client)).status).toBe(403);
      expect((await who.client.get(exportsUrl(w, `/${id}`))).status).toBe(403);
      expect((await who.client.post(exportsUrl(w, `/${id}/download`))).status).toBe(403);
    }
    expect((await client().get(exportsUrl(w))).status).toBe(401);
    // A person who is in no way part of this workspace cannot even tell it exists.
    expect((await w.other.get(exportsUrl(w))).status).toBe(404);
    expect((await ask(w, w.other)).status).toBe(404);
    expect((await w.other.get(exportsUrl(w, `/${id}`))).status).toBe(404);
    expect((await w.other.post(exportsUrl(w, `/${id}/download`))).status).toBe(404);
    // Nothing the refused people did changed anything.
    expect(await prisma.dataExport.count()).toBe(1);
    expect(dataExportJobs).toEqual([id]);
  });
});

describe('asking for an export', () => {
  it('writes a queued row, hands it to the worker and audits it, naming the private projects', async () => {
    const w = await world();
    await privateProject(w);
    const res = await ask(w);
    expect(res.status).toBe(202);
    const dto = res.body.data.export;
    expect(dto).toMatchObject({
      status: 'queued',
      requestedBy: { name: 'Olive Owner' },
      canDownload: false,
      sizeBytes: null,
      expiresAt: null,
    });
    expect(dataExportJobs).toEqual([dto.id]);
    const row = await prisma.dataExport.findUniqueOrThrow({ where: { id: dto.id } });
    expect(row.organizationId).toBe(w.org.id);
    expect(row.activeOrganizationId).toBe(w.org.id);

    const entry = await prisma.activityLog.findFirstOrThrow({
      where: { organizationId: w.org.id, action: 'data_export.requested' },
    });
    expect(entry.metadata).toMatchObject({
      exportId: dto.id,
      includesPrivateProjects: true,
      privateProjects: 1,
      includesAttachments: false,
    });
    expect(entry.actorId).toBeTruthy();

    const list = (await w.owner.get(exportsUrl(w)).expect(200)).body.data;
    expect(list.exports.map((e: { id: string }) => e.id)).toEqual([dto.id]);
    expect(list.canRequest).toBe(false);
    expect(list.blockedReason).toBe('in_progress');
    const one = (await w.owner.get(exportsUrl(w, `/${dto.id}`)).expect(200)).body.data.export;
    expect(one.id).toBe(dto.id);
  });

  it('keeps the list newest first and tells the screen when it can ask again', async () => {
    const w = await world();
    const first = await askAndBuild(w);
    const second = await askAndBuild(w);
    const list = (await w.owner.get(exportsUrl(w)).expect(200)).body.data;
    expect(list.exports.map((e: { id: string }) => e.id)).toEqual([second, first]);
    expect(list.exports[0]).toMatchObject({ status: 'done', canDownload: true });
    expect(list.exports[0].sizeBytes).toBeGreaterThan(0);
    expect(list.canRequest).toBe(false);
    expect(list.blockedReason).toBe('daily_limit');
    const firstRow = await prisma.dataExport.findUniqueOrThrow({ where: { id: first } });
    expect(new Date(list.nextRequestAt).getTime()).toBe(firstRow.createdAt.getTime() + DAY);
  });
});

describe('two a day', () => {
  it('refuses the third request in 24 hours, and allows it once the first is older than that', async () => {
    const w = await world();
    const first = await askAndBuild(w);
    await askAndBuild(w);
    const third = await ask(w);
    expect(third.status).toBe(429);
    expect(third.body.code).toBe('DATA_EXPORT_LIMIT');
    expect(await prisma.dataExport.count()).toBe(2);

    await prisma.dataExport.update({
      where: { id: first },
      data: { createdAt: new Date(Date.now() - 25 * HOUR) },
    });
    const again = await ask(w);
    expect(again.status).toBe(202);
  });

  it('counts a failed request too', async () => {
    const w = await world();
    failures.put = 'disk full';
    const failed = idOf(await ask(w));
    expect(await runDataExport(failed)).toBe('failed');
    failures.put = null;
    await askAndBuild(w);
    expect((await ask(w)).status).toBe(429);
  });

  it('counts each workspace on its own', async () => {
    const w = await world();
    await askAndBuild(w);
    await askAndBuild(w);
    expect((await ask(w)).status).toBe(429);
    // Otto's workspace has asked for nothing.
    const theirs = { base: `/organizations/${w.otherOrg.id}` };
    expect((await w.other.post(exportsUrl(theirs))).status).toBe(202);
  });
});

describe('one running at a time', () => {
  it('leaves exactly one export when two requests arrive at the same moment', async () => {
    const w = await world();
    const [a, b] = await Promise.all([ask(w), ask(w)]);
    expect([a.status, b.status].sort()).toEqual([202, 409]);
    const refused = a.status === 409 ? a : b;
    expect(refused.body.code).toBe('EXPORT_IN_PROGRESS');
    expect(await prisma.dataExport.count({ where: { organizationId: w.org.id } })).toBe(1);
    expect(dataExportJobs).toHaveLength(1);
  });

  it('holds in the database too: a second queued or running row cannot be written', async () => {
    const w = await world();
    const id = idOf(await ask(w));
    await expect(
      prisma.dataExport.create({
        data: { organizationId: w.org.id, status: 'running', activeOrganizationId: w.org.id },
      }),
    ).rejects.toMatchObject({ code: 'P2002' });
    expect(await prisma.dataExport.count()).toBe(1);

    // A running export holds the slot just as a queued one does.
    await prisma.dataExport.update({ where: { id }, data: { status: 'running', startedAt: new Date() } });
    const refused = await ask(w);
    expect(refused.status).toBe(409);
    expect(refused.body.code).toBe('EXPORT_IN_PROGRESS');
  });

  it('frees the slot when the export finishes, and does not block another workspace', async () => {
    const w = await world();
    const id = idOf(await ask(w));
    const theirs = { base: `/organizations/${w.otherOrg.id}` };
    // Another workspace is not held up by this one.
    expect((await w.other.post(exportsUrl(theirs))).status).toBe(202);
    expect(await runDataExport(id)).toBe('done');
    const row = await prisma.dataExport.findUniqueOrThrow({ where: { id } });
    expect(row.activeOrganizationId).toBeNull();
    expect((await ask(w)).status).toBe(202);
  });
});

describe('building it', () => {
  it('stores the ZIP, records its size and sets the expiry 7 days after it was built', async () => {
    const w = await world();
    const id = await askAndBuild(w);
    const row = await prisma.dataExport.findUniqueOrThrow({ where: { id } });
    expect(row.status).toBe('done');
    expect(row.storageKey).toBe(`orgs/${w.org.id}/exports/${id}.zip`);
    const stored = objects.get(row.storageKey!)!;
    expect(stored.contentType).toBe('application/zip');
    expect(Number(row.sizeBytes)).toBe(stored.body.length);
    expect(row.startedAt).not.toBeNull();
    expect(row.expiresAt!.getTime() - row.finishedAt!.getTime()).toBe(DATA_EXPORT_KEEP_DAYS * DAY);
    expect(row.error).toBeNull();

    const entry = await prisma.activityLog.findFirstOrThrow({
      where: { organizationId: w.org.id, action: 'data_export.completed' },
    });
    expect(entry.metadata).toMatchObject({ exportId: id, includesPrivateProjects: true });
  });

  it('claims a queued export once: a second run, or a run of a finished one, does nothing', async () => {
    const w = await world();
    const id = idOf(await ask(w));
    expect(await runDataExport(id)).toBe('done');
    expect(await runDataExport(id)).toBe('skipped');
    expect(await runDataExport('00000000-0000-4000-8000-000000000000')).toBe('skipped');
    expect([...objects.keys()]).toEqual([`orgs/${w.org.id}/exports/${id}.zip`]);
  });
});

describe('the download link', () => {
  it('is made on request, valid for 24 hours, and audited', async () => {
    const w = await world();
    const id = await askAndBuild(w);
    const before = Date.now();
    const res = await w.owner.post(exportsUrl(w, `/${id}/download`)).expect(200);
    const { url, expiresAt, filename } = res.body.data;
    expect(url).toContain(`orgs/${w.org.id}/exports/${id}.zip`);
    expect(filename).toMatch(new RegExp(`^workhuddle-export-${w.org.slug}-\\d{4}-\\d{2}-\\d{2}\\.zip$`));
    const lifetime = linkExpiry(url) - before;
    expect(lifetime).toBeGreaterThan(DAY - 60_000);
    expect(lifetime).toBeLessThan(DAY + 60_000);
    expect(new Date(expiresAt).getTime()).toBeCloseTo(linkExpiry(url), -3);

    const entry = await prisma.activityLog.findFirstOrThrow({
      where: { organizationId: w.org.id, action: 'data_export.downloaded' },
    });
    expect(entry.metadata).toMatchObject({ exportId: id });
    expect(entry.actorId).toBeTruthy();
    // Each request makes its own link and its own audit entry.
    await w.owner.post(exportsUrl(w, `/${id}/download`)).expect(200);
    expect(
      await prisma.activityLog.count({
        where: { organizationId: w.org.id, action: 'data_export.downloaded' },
      }),
    ).toBe(2);
  });

  it('never outlives the file: with 2 hours left the link lasts 2 hours', async () => {
    const w = await world();
    const id = await askAndBuild(w);
    await prisma.dataExport.update({ where: { id }, data: { expiresAt: new Date(Date.now() + 2 * HOUR) } });
    const before = Date.now();
    const res = await w.owner.post(exportsUrl(w, `/${id}/download`)).expect(200);
    const lifetime = linkExpiry(res.body.data.url) - before;
    expect(lifetime).toBeGreaterThan(2 * HOUR - 60_000);
    expect(lifetime).toBeLessThan(2 * HOUR + 60_000);
  });

  it('is refused while the export is not ready, and after it has expired', async () => {
    const w = await world();
    const id = idOf(await ask(w));
    const early = await w.owner.post(exportsUrl(w, `/${id}/download`));
    expect(early.status).toBe(409);
    expect(early.body.code).toBe('EXPORT_NOT_READY');

    await runDataExport(id);
    // Past its expiry but not yet cleaned up: still refused.
    await prisma.dataExport.update({ where: { id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    const late = await w.owner.post(exportsUrl(w, `/${id}/download`));
    expect(late.status).toBe(410);
    expect(late.body.code).toBe('EXPORT_EXPIRED');
    expect((await w.owner.get(exportsUrl(w, `/${id}`)).expect(200)).body.data.export.canDownload).toBe(false);
    expect(
      await prisma.activityLog.count({ where: { organizationId: w.org.id, action: 'data_export.downloaded' } }),
    ).toBe(0);
  });
});

describe('purging after 7 days', () => {
  it('deletes the file, marks the export expired and audits it; before that it leaves it alone', async () => {
    const w = await world();
    const id = await askAndBuild(w);
    const key = `orgs/${w.org.id}/exports/${id}.zip`;

    const early = await purgeDataExports(new Date(Date.now() + 6 * DAY));
    expect(early.expired).toBe(0);
    expect(objects.has(key)).toBe(true);
    expect((await prisma.dataExport.findUniqueOrThrow({ where: { id } })).status).toBe('done');

    const late = await purgeDataExports(new Date(Date.now() + (DATA_EXPORT_KEEP_DAYS + 1) * DAY));
    expect(late.expired).toBe(1);
    expect(objects.has(key)).toBe(false);
    expect(removed).toContain(key);
    const row = await prisma.dataExport.findUniqueOrThrow({ where: { id } });
    expect(row.status).toBe('expired');
    expect(row.storageKey).toBeNull();
    const entry = await prisma.activityLog.findFirstOrThrow({
      where: { organizationId: w.org.id, action: 'data_export.expired' },
    });
    expect(entry.metadata).toMatchObject({ exportId: id });
    expect(entry.actorId).toBeNull();

    const link = await w.owner.post(exportsUrl(w, `/${id}/download`));
    expect(link.status).toBe(410);
    // Running it again changes nothing.
    expect((await purgeDataExports(new Date(Date.now() + 9 * DAY))).expired).toBe(0);
  });
});

describe('a job that never finishes', () => {
  it('marks a running export older than an hour failed, frees the slot and tells the owner', async () => {
    const w = await world();
    const owner = await prisma.organizationMember.findFirstOrThrow({
      where: { organizationId: w.org.id, role: 'owner' },
    });
    const stuck = await prisma.dataExport.create({
      data: {
        organizationId: w.org.id,
        requestedById: owner.id,
        status: 'running',
        activeOrganizationId: w.org.id,
        createdAt: new Date(Date.now() - 2 * HOUR),
        startedAt: new Date(Date.now() - 2 * HOUR),
      },
    });
    // Another workspace's export that started 30 minutes ago is fine and stays running.
    const otherOwner = await prisma.organizationMember.findFirstOrThrow({
      where: { organizationId: w.otherOrg.id },
    });
    const fine = await prisma.dataExport.create({
      data: {
        organizationId: w.otherOrg.id,
        requestedById: otherOwner.id,
        status: 'running',
        activeOrganizationId: w.otherOrg.id,
        startedAt: new Date(Date.now() - 30 * 60_000),
      },
    });

    const result = await purgeDataExports();
    expect(result.failed).toBe(1);
    const row = await prisma.dataExport.findUniqueOrThrow({ where: { id: stuck.id } });
    expect(row.status).toBe('failed');
    expect(row.error).toMatch(/hour/);
    expect(row.activeOrganizationId).toBeNull();
    expect(row.finishedAt).not.toBeNull();
    expect((await prisma.dataExport.findUniqueOrThrow({ where: { id: fine.id } })).status).toBe('running');

    const entry = await prisma.activityLog.findFirstOrThrow({
      where: { organizationId: w.org.id, action: 'data_export.failed' },
    });
    expect(entry.metadata).toMatchObject({ exportId: stuck.id, stuck: true });

    await drain();
    const inbox = (await w.owner.get(`${w.base}/notifications?pageSize=50`).expect(200)).body.data.items;
    expect(inbox.filter((i: { kind: string }) => i.kind === 'data_export')).toHaveLength(1);
    // The slot is free again.
    expect((await ask(w)).status).toBe(202);
  });

  it('fails a queued export that nobody picked up for an hour and queues a younger one again', async () => {
    const w = await world();
    const owner = await prisma.organizationMember.findFirstOrThrow({
      where: { organizationId: w.org.id, role: 'owner' },
    });
    const old = await prisma.dataExport.create({
      data: {
        organizationId: w.org.id,
        requestedById: owner.id,
        status: 'queued',
        activeOrganizationId: w.org.id,
        createdAt: new Date(Date.now() - 90 * 60_000),
      },
    });
    expect((await purgeDataExports()).failed).toBe(1);
    expect((await prisma.dataExport.findUniqueOrThrow({ where: { id: old.id } })).status).toBe('failed');

    // Five minutes old: Redis may have been down, so it is handed to the queue again.
    const waiting = await prisma.dataExport.create({
      data: {
        organizationId: w.org.id,
        requestedById: owner.id,
        status: 'queued',
        activeOrganizationId: w.org.id,
        createdAt: new Date(Date.now() - 5 * 60_000),
      },
    });
    const result = await purgeDataExports();
    expect(result.failed).toBe(0);
    expect(result.requeued).toBe(1);
    expect(dataExportJobs).toEqual([waiting.id]);
    expect((await prisma.dataExport.findUniqueOrThrow({ where: { id: waiting.id } })).status).toBe('queued');
  });

  it('does not overwrite an export that finished while the purge was looking', async () => {
    const w = await world();
    const id = await askAndBuild(w);
    expect(await failDataExport(id, { message: 'Too late' })).toBe(false);
    const row = await prisma.dataExport.findUniqueOrThrow({ where: { id } });
    expect(row.status).toBe('done');
    expect(row.error).toBeNull();
  });
});

describe('a failed build', () => {
  it('records a safe error, removes the partial file, frees the slot and tells the owner only', async () => {
    const w = await world();
    const id = idOf(await ask(w));
    failures.put = 'disk full at /var/secret/path';
    expect(await runDataExport(id)).toBe('failed');

    const row = await prisma.dataExport.findUniqueOrThrow({ where: { id } });
    expect(row.status).toBe('failed');
    expect(row.activeOrganizationId).toBeNull();
    expect(row.finishedAt).not.toBeNull();
    expect(row.storageKey).toBeNull();
    expect(row.error).toBeTruthy();
    // What went wrong inside is logged, not shown to the person.
    expect(row.error).not.toContain('disk full');
    expect(row.error).not.toContain('/var/secret');
    expect(removed).toContain(`orgs/${w.org.id}/exports/${id}.zip`);
    expect(objects.size).toBe(0);

    const entry = await prisma.activityLog.findFirstOrThrow({
      where: { organizationId: w.org.id, action: 'data_export.failed' },
    });
    expect(entry.metadata).toMatchObject({ exportId: id });

    // The failure is in the outbox, written with the change.
    const owner = await prisma.organizationMember.findFirstOrThrow({
      where: { organizationId: w.org.id, role: 'owner' },
    });
    const event = await prisma.outboxEvent.findFirstOrThrow({
      where: { organizationId: w.org.id, type: 'data_export.failed' },
    });
    expect(event.payload).toEqual({
      organizationId: w.org.id,
      exportId: id,
      actorId: null,
      requestedById: owner.id,
    });

    await drain();
    const inboxOf = async (who: Client) =>
      (await who.get(`${w.base}/notifications?pageSize=50`).expect(200)).body.data.items as {
        kind: string;
        summary: string;
      }[];
    const mine = (await inboxOf(w.owner)).filter((i) => i.kind === 'data_export');
    expect(mine).toHaveLength(1);
    expect(mine[0]!.summary).toMatch(/data export failed/i);
    // Nobody else, not even an admin, hears about it.
    for (const who of [w.admin, w.manager, w.ann]) {
      expect((await inboxOf(who.client)).filter((i) => i.kind === 'data_export')).toHaveLength(0);
    }
    // Handling the same event again does not make a second notice.
    await handleOutboxEvent(event.id);
    expect((await inboxOf(w.owner)).filter((i) => i.kind === 'data_export')).toHaveLength(1);

    // Asking again works.
    failures.put = null;
    const retry = idOf(await ask(w));
    expect(await runDataExport(retry)).toBe('done');
  });

  it('never exposes another workspace through the failure notice', async () => {
    const w = await world();
    const id = idOf(await ask(w));
    failures.put = 'boom';
    await runDataExport(id);
    await drain();
    const theirs = (await w.other.get(`/organizations/${w.otherOrg.id}/notifications?pageSize=50`).expect(200))
      .body.data.items as { kind: string }[];
    expect(theirs.filter((i) => i.kind === 'data_export')).toHaveLength(0);
  });
});

describe('another workspace', () => {
  it('cannot read, list or download this workspace exports, whichever URL it tries', async () => {
    const w = await world();
    const mine = await askAndBuild(w);
    const theirs = { base: `/organizations/${w.otherOrg.id}` };
    const theirExport = idOf(await w.other.post(exportsUrl(theirs)));

    // Their list holds only theirs.
    const list = (await w.other.get(exportsUrl(theirs)).expect(200)).body.data.exports;
    expect(list.map((e: { id: string }) => e.id)).toEqual([theirExport]);
    // My export id through THEIR workspace is not found, and so is theirs through mine.
    expect((await w.other.get(exportsUrl(theirs, `/${mine}`))).status).toBe(404);
    expect((await w.other.post(exportsUrl(theirs, `/${mine}/download`))).status).toBe(404);
    expect((await w.owner.get(exportsUrl(w, `/${theirExport}`))).status).toBe(404);
    expect((await w.owner.post(exportsUrl(w, `/${theirExport}/download`))).status).toBe(404);
    expect(
      await prisma.activityLog.count({ where: { action: 'data_export.downloaded' } }),
    ).toBe(0);
  });
});
