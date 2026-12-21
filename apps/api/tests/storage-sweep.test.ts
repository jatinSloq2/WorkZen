import { randomUUID } from 'node:crypto';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import type { ObjectLister } from '../src/lib/storage-list';
import {
  ATTACHMENT_KEY,
  SWEPT_PREFIX,
  sweepAttachmentObjects,
} from '../src/modules/attachments/attachments.sweep';
import { createOrg, resetDatabase, resetKeepingUsers, signedInClient } from './helpers';
import { getStorage, objects, removed } from './fake-storage';

// The account is made once and reused; every test gets a fresh workspace and an empty fake bucket.
beforeAll(resetDatabase);
beforeEach(async () => {
  await resetKeepingUsers();
  objects.clear();
  removed.length = 0;
});

const DAY = 86_400_000;
const daysAgo = (n: number) => new Date(Date.now() - n * DAY);
const sweep = (options: Parameters<typeof sweepAttachmentObjects>[0] = {}) =>
  sweepAttachmentObjects({ graceDays: 7, includeUnreferenced: false, ...options });

type Workspace = { orgId: string; issueId: string };

/** A workspace with one issue, which is all an attachment row needs to point at. */
async function workspace(name = 'Acme Studio'): Promise<Workspace> {
  const owner = await signedInClient('owner@example.com', 'Olive Owner');
  const org = await createOrg(owner, name);
  const project = (await owner.post(`/organizations/${org.id}/projects`, { key: 'WEB', name: 'Web' }).expect(201)).body.data.project as { id: string };
  const issue = (await owner.post(`/organizations/${org.id}/issues`, { projectId: project.id, title: 'Issue' }).expect(201)).body.data.issue as { id: string };
  return { orgId: org.id, issueId: issue.id };
}

const keyFor = (w: Workspace) => `orgs/${w.orgId}/issues/${w.issueId}/${randomUUID()}`;
const put = (key: string) => objects.set(key, { body: Buffer.from('file'), contentType: 'image/png' });

/** An attachment row. `removedDaysAgo` null means it is live. */
async function attach(w: Workspace, key: string, removedDaysAgo: number | null) {
  return prisma.attachment.create({
    data: {
      organizationId: w.orgId,
      issueId: w.issueId,
      filename: 'file.png',
      contentType: 'image/png',
      size: 4,
      storageKey: key,
      deletedAt: removedDaysAgo === null ? null : daysAgo(removedDaysAgo),
    },
  });
}

describe('files nobody uses', () => {
  it('deletes the file of an attachment removed longer ago than the grace period', async () => {
    const w = await workspace();
    const key = keyFor(w);
    put(key);
    const row = await attach(w, key, 10);

    const result = await sweep();

    expect(result).toMatchObject({ checked: 1, deleted: 1, kept: 0, failed: 0 });
    expect(removed).toEqual([key]);
    expect(objects.has(key)).toBe(false);
    // The row stays as history, and no longer points at a file that is gone.
    const after = await prisma.attachment.findUniqueOrThrow({ where: { id: row.id } });
    expect(after.storageKey).toBe(`${SWEPT_PREFIX}${key}`);
    expect(after.deletedAt).not.toBeNull();
  });

  it('keeps a file that another attachment still uses, as after a merge', async () => {
    const w = await workspace();
    const key = keyFor(w);
    put(key);
    await attach(w, key, 30); // the removed original
    await attach(w, key, null); // the live copy
    const result = await sweep();
    expect(result).toMatchObject({ checked: 1, deleted: 0, kept: 1 });
    expect(removed).toEqual([]);
    expect(objects.has(key)).toBe(true);
  });

  it('keeps a file that a live row in ANOTHER organization uses', async () => {
    const a = await workspace('Org A');
    const b = await workspace('Org B');
    const key = keyFor(a);
    put(key);
    await attach(a, key, 30);
    await attach(b, key, null);
    expect(await sweep()).toMatchObject({ deleted: 0, kept: 1 });
    expect(objects.has(key)).toBe(true);
  });

  it('keeps a file whose newest removal is inside the grace period', async () => {
    const w = await workspace();
    const recent = keyFor(w);
    const mixed = keyFor(w);
    put(recent);
    put(mixed);
    await attach(w, recent, 2);
    await attach(w, mixed, 30); // old...
    await attach(w, mixed, 1); // ...but a newer removal shares the file
    const result = await sweep();
    expect(result).toMatchObject({ deleted: 0, kept: 1 }); // only `mixed` has a row old enough to be looked at
    expect(removed).toEqual([]);
    expect(objects.has(recent)).toBe(true);
    expect(objects.has(mixed)).toBe(true);
  });

  it('uses the grace period it is given', async () => {
    const w = await workspace();
    const key = keyFor(w);
    put(key);
    await attach(w, key, 3);
    expect((await sweep({ graceDays: 7 })).deleted).toBe(0);
    expect((await sweep({ graceDays: 2 })).deleted).toBe(1);
  });

  it('is idempotent: a second run finds nothing and deletes nothing', async () => {
    const w = await workspace();
    const key = keyFor(w);
    put(key);
    await attach(w, key, 10);
    await sweep();
    removed.length = 0;
    const again = await sweep();
    expect(again).toMatchObject({ checked: 0, deleted: 0, kept: 0, failed: 0 });
    expect(removed).toEqual([]);
  });

  it('handles several files, in batches', async () => {
    const w = await workspace();
    const keys = Array.from({ length: 5 }, () => keyFor(w));
    keys.forEach(put);
    for (const k of keys) await attach(w, k, 10);
    const live = keyFor(w);
    put(live);
    await attach(w, live, null);

    const result = await sweep({ batchSize: 2 });
    expect(result).toMatchObject({ checked: 5, deleted: 5 });
    expect([...removed].sort()).toEqual([...keys].sort());
    expect(objects.has(live)).toBe(true);
  });

  it('deletes a file shared only by removed rows, and marks every one of them', async () => {
    const w = await workspace();
    const key = keyFor(w);
    put(key);
    await attach(w, key, 40);
    await attach(w, key, 20);
    expect(await sweep()).toMatchObject({ checked: 1, deleted: 1 });
    expect(removed).toEqual([key]); // the file once, not once per row
    const rows = await prisma.attachment.findMany({ where: { organizationId: w.orgId } });
    expect(rows.every((r) => r.storageKey === `${SWEPT_PREFIX}${key}`)).toBe(true);
  });

  it('leaves a row alone, and tries again next time, when the file cannot be deleted', async () => {
    const w = await workspace();
    const bad = keyFor(w);
    const good = keyFor(w);
    put(bad);
    put(good);
    const badRow = await attach(w, bad, 10);
    await attach(w, good, 10);
    const flaky = {
      ...getStorage(),
      remove: async (key: string) => {
        if (key === bad) throw new Error('storage is down');
        return getStorage().remove(key);
      },
    };

    const first = await sweep({ storage: flaky });
    expect(first).toMatchObject({ deleted: 1, failed: 1 });
    expect(objects.has(good)).toBe(false);
    expect(objects.has(bad)).toBe(true);
    expect((await prisma.attachment.findUniqueOrThrow({ where: { id: badRow.id } })).storageKey).toBe(bad);

    const second = await sweep();
    expect(second).toMatchObject({ deleted: 1, failed: 0 });
    expect(objects.has(bad)).toBe(false);
  });
});

describe('what it never touches', () => {
  it('ignores keys that are not attachment keys, whatever their rows say', async () => {
    const w = await workspace();
    const keys = [
      `orgs/${w.orgId}/exports/${randomUUID()}.zip`,
      `orgs/${w.orgId}/imports/${randomUUID()}`,
      `orgs/${w.orgId}/issues/${w.issueId}/not-a-uuid`,
      `orgs/${w.orgId}/issues/${w.issueId}/${randomUUID()}/extra`,
      `other-prefix/${randomUUID()}`,
      `orgs/${w.orgId}`,
    ];
    keys.forEach(put);
    for (const k of keys) await attach(w, k, 30);

    const result = await sweep();

    expect(result).toMatchObject({ checked: 0, deleted: 0 });
    expect(removed).toEqual([]);
    for (const k of keys) expect(objects.has(k)).toBe(true);
    // Nothing about those rows changed either.
    const rows = await prisma.attachment.findMany({ where: { organizationId: w.orgId } });
    expect(rows.map((r) => r.storageKey).sort()).toEqual([...keys].sort());
  });

  it('only ever matches the exact shape of an attachment key', () => {
    const id = () => randomUUID();
    expect(ATTACHMENT_KEY.test(`orgs/${id()}/issues/${id()}/${id()}`)).toBe(true);
    for (const bad of [
      `orgs/${id()}/exports/${id()}.zip`,
      `orgs/${id()}/imports/${id()}`,
      `orgs/${id()}/issues/${id()}`,
      `orgs/${id()}/issues/${id()}/${id()}/`,
      `x/orgs/${id()}/issues/${id()}/${id()}`,
      `${SWEPT_PREFIX}orgs/${id()}/issues/${id()}/${id()}`,
      '',
    ]) {
      expect(ATTACHMENT_KEY.test(bad)).toBe(false);
    }
  });
});

describe('files with no row at all (opt in)', () => {
  const modified = new Map<string, Date>();
  // Two objects per page, so paging is exercised. The token is the last key listed, as with S3, so
  // deleting objects while paging does not shift the pages.
  const lister: ObjectLister = async (prefix, token) => {
    const after = token ?? '';
    const rest = [...objects.keys()].filter((k) => k.startsWith(prefix) && k > after).sort();
    const page = rest.slice(0, 2);
    return {
      objects: page.map((key) => ({ key, lastModified: modified.get(key) ?? daysAgo(30) })),
      next: rest.length > 2 ? page[1] : undefined,
    };
  };
  beforeEach(() => modified.clear());

  it('does nothing unless it is switched on', async () => {
    const w = await workspace();
    const orphan = keyFor(w);
    put(orphan);
    await sweepAttachmentObjects({ graceDays: 7, includeUnreferenced: false, lister });
    expect(objects.has(orphan)).toBe(true);
  });

  it('deletes an old file nothing points at, and keeps everything else', async () => {
    const w = await workspace();
    const orphan = keyFor(w);
    const young = keyFor(w);
    const live = keyFor(w);
    const removedRow = keyFor(w); // its row is only removed, not yet swept: pass 1's business, not this pass's
    const exportFile = `orgs/${w.orgId}/exports/${randomUUID()}.zip`;
    const importFile = `orgs/${w.orgId}/imports/${randomUUID()}`;
    [orphan, young, live, removedRow, exportFile, importFile].forEach(put);
    modified.set(young, daysAgo(1));
    await attach(w, live, null);
    await attach(w, removedRow, 3); // inside the grace period

    const result = await sweepAttachmentObjects({ graceDays: 7, includeUnreferenced: true, lister });

    expect(result).toMatchObject({ unreferencedDeleted: 1, unreferencedFailed: 0 });
    expect(removed).toEqual([orphan]);
    for (const k of [young, live, removedRow, exportFile, importFile]) expect(objects.has(k)).toBe(true);
  });

  it('never deletes a file a row in another organization points at', async () => {
    const a = await workspace('Org A');
    const b = await workspace('Org B');
    const key = keyFor(a);
    put(key);
    await attach(b, key, null);
    await sweepAttachmentObjects({ graceDays: 7, includeUnreferenced: true, lister });
    expect(objects.has(key)).toBe(true);
  });

  it('is idempotent and bounded by the page limit', async () => {
    const w = await workspace();
    const keys = Array.from({ length: 6 }, () => keyFor(w));
    keys.forEach(put);
    const first = await sweepAttachmentObjects({ graceDays: 7, includeUnreferenced: true, lister, maxListPages: 2 });
    expect(first.unreferencedDeleted).toBe(4); // two pages of two objects
    await sweepAttachmentObjects({ graceDays: 7, includeUnreferenced: true, lister });
    expect(objects.size).toBe(0);
    removed.length = 0;
    expect((await sweepAttachmentObjects({ graceDays: 7, includeUnreferenced: true, lister })).unreferencedDeleted).toBe(0);
    expect(removed).toEqual([]);
  });
});
