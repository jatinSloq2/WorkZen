import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ATTACHMENTS_PER_ISSUE, ATTACHMENT_MAX_BYTES } from '@work/shared';
import { prisma } from '../src/lib/prisma';
import { addMember, createOrg, rawPost, resetDatabase, resetKeepingUsers, signedInClient } from './helpers';
import { objects, removed } from './fake-storage';

// The accounts of this file are made once and reused; every test still gets fresh workspaces.
beforeAll(resetDatabase);
beforeEach(async () => {
  await resetKeepingUsers();
  objects.clear();
  removed.length = 0;
});

async function setup() {
  const owner = await signedInClient('owner@example.com', 'Olive Owner');
  const org = await createOrg(owner, 'Acme Studio');
  const admin = await addMember(owner, org.id, 'admin@example.com', 'admin', 'Ada Admin');
  const manager = await addMember(owner, org.id, 'manager@example.com', 'manager', 'Mia Manager');
  const employee = await addMember(owner, org.id, 'emp@example.com', 'employee', 'Eli Employee');
  const other = await addMember(owner, org.id, 'other@example.com', 'employee', 'Otto Other');
  const viewer = await addMember(owner, org.id, 'viewer@example.com', 'viewer', 'Vera Viewer');
  return { owner, org, admin, manager, employee, other, viewer };
}
type S = Awaited<ReturnType<typeof setup>>;
type Client = S['owner'];

const base = (s: S) => `/organizations/${s.org.id}`;
async function project(s: S, key = 'WEB', extra: object = {}) {
  const res = await s.owner.post(`${base(s)}/projects`, { key, name: `Project ${key}`, ...extra }).expect(201);
  return res.body.data.project as { id: string };
}
async function issue(s: S, projectId: string, title = 'An issue') {
  const res = await s.owner.post(`${base(s)}/issues`, { projectId, title }).expect(201);
  return res.body.data.issue as { id: string; key: string };
}
async function withIssue() {
  const s = await setup();
  const p = await project(s);
  return { s, p, i: await issue(s, p.id) };
}
const url = (s: S, id: string, rest = '') => `${base(s)}/issues/${id}/attachments${rest}`;

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)]);
const PDF = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(64, 2)]);
const ZIP = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(64, 3)]);

const upload = (s: S, who: Client, id: string, name: string, buf: Buffer, type: string) =>
  rawPost(who, url(s, id, `?filename=${encodeURIComponent(name)}`), buf, type);

type Att = { id: string; filename: string; contentType: string; size: number; isImage: boolean; canDelete: boolean };
const attach = async (s: S, id: string, who: Client = s.employee.client, name = 'shot.png', buf = PNG, type = 'image/png') =>
  (await upload(s, who, id, name, buf, type).expect(201)).body.data.attachment as Att;

describe('uploading', () => {
  it('stores an allowed file in private storage and lists it', async () => {
    const { s, i } = await withIssue();
    const a = await attach(s, i.id);
    expect(a).toMatchObject({ filename: 'shot.png', contentType: 'image/png', size: PNG.length, isImage: true });
    const row = await prisma.attachment.findUniqueOrThrow({ where: { id: a.id } });
    expect(row.storageKey).toMatch(new RegExp(`^orgs/${s.org.id}/issues/${i.id}/[0-9a-f-]{36}$`));
    expect(objects.get(row.storageKey)?.body.equals(PNG)).toBe(true);
    expect(objects.get(row.storageKey)?.contentType).toBe('image/png');

    const list = await s.viewer.client.get(url(s, i.id)).expect(200);
    expect(list.body.data.attachments.map((x: Att) => x.filename)).toEqual(['shot.png']);
  });

  it('accepts a PDF and a zip with the right extension', async () => {
    const { s, i } = await withIssue();
    await attach(s, i.id, s.employee.client, 'spec.pdf', PDF, 'application/pdf');
    await attach(s, i.id, s.employee.client, 'bundle.zip', ZIP, 'application/zip');
    await attach(s, i.id, s.employee.client, 'notes.txt', Buffer.from('plain notes'), 'text/plain; charset=utf-8');
    expect(await prisma.attachment.count({ where: { issueId: i.id } })).toBe(3);
  });

  it('refuses types that are not allowed, including ones that can run in a browser', async () => {
    const { s, i } = await withIssue();
    const cases: [string, Buffer, string][] = [
      ['page.html', Buffer.from('<script>alert(1)</script>'), 'text/html'],
      ['image.svg', Buffer.from('<svg onload=alert(1)></svg>'), 'image/svg+xml'],
      ['run.exe', Buffer.from('MZ....'), 'application/x-msdownload'],
      ['x.js', Buffer.from('alert(1)'), 'application/javascript'],
      ['data.bin', Buffer.alloc(10, 1), 'application/octet-stream'],
    ];
    for (const [name, buf, type] of cases) {
      const res = await upload(s, s.employee.client, i.id, name, buf, type);
      expect(res.status).toBe(415);
      expect(res.body.code).toBe('UNSUPPORTED_FILE_TYPE');
    }
    expect(objects.size).toBe(0);
    expect(await prisma.attachment.count()).toBe(0);
  });

  it('refuses a file whose name or contents do not match its type', async () => {
    const { s, i } = await withIssue();
    const wrongName = await upload(s, s.employee.client, i.id, 'shot.exe', PNG, 'image/png');
    expect(wrongName.status).toBe(415);
    expect(wrongName.body.code).toBe('FILE_EXTENSION_MISMATCH');

    const script = await upload(s, s.employee.client, i.id, 'shot.png', Buffer.from('<script>alert(1)</script>'), 'image/png');
    expect(script.status).toBe(415);
    expect(script.body.code).toBe('FILE_CONTENT_MISMATCH');

    const markupAsText = await upload(s, s.employee.client, i.id, 'a.txt', Buffer.from('<html><script>x</script>'), 'text/plain');
    expect(markupAsText.status).toBe(415);
    const binaryAsText = await upload(s, s.employee.client, i.id, 'a.txt', Buffer.from([65, 0, 66]), 'text/plain');
    expect(binaryAsText.status).toBe(415);
    const pdfAsPng = await upload(s, s.employee.client, i.id, 'a.png', PDF, 'image/png');
    expect(pdfAsPng.status).toBe(415);
    expect(objects.size).toBe(0);
  });

  it('refuses an empty file and a file over the size limit', async () => {
    const { s, i } = await withIssue();
    const empty = await upload(s, s.employee.client, i.id, 'a.png', Buffer.alloc(0), 'image/png');
    expect(empty.status).toBe(422);

    const big = Buffer.concat([PNG, Buffer.alloc(ATTACHMENT_MAX_BYTES, 1)]);
    const res = await upload(s, s.employee.client, i.id, 'big.png', big, 'image/png');
    expect(res.status).toBe(413);
    expect(objects.size).toBe(0);
    expect(await prisma.attachment.count()).toBe(0);
  });

  it('keeps a hostile file name out of the storage key and the stored name', async () => {
    const { s, i } = await withIssue();
    const a = await attach(s, i.id, s.employee.client, '../../etc/passwd\u0000.png');
    expect(a.filename).toBe('passwd.png');
    const row = await prisma.attachment.findUniqueOrThrow({ where: { id: a.id } });
    expect(row.storageKey).not.toContain('passwd');
    expect(row.storageKey).not.toContain('..');
  });

  it('needs a file name', async () => {
    const { s, i } = await withIssue();
    const res = await rawPost(s.employee.client, url(s, i.id), PNG, 'image/png');
    expect(res.status).toBe(422);
  });

  it('refuses viewers before reading the file, and read-only issues', async () => {
    const { s, p, i } = await withIssue();
    expect((await upload(s, s.viewer.client, i.id, 'a.png', PNG, 'image/png')).status).toBe(403);
    const target = await issue(s, p.id, 'Target');
    await s.owner.post(`${base(s)}/issues/${i.id}/merge`, { into: target.key }).expect(200);
    expect((await upload(s, s.employee.client, i.id, 'a.png', PNG, 'image/png')).status).toBe(409);
    await s.owner.post(`${base(s)}/projects/${p.id}/archive`).expect(200);
    expect((await upload(s, s.employee.client, target.id, 'a.png', PNG, 'image/png')).status).toBe(409);
    expect(objects.size).toBe(0);
  });

  it('limits the number of files on one issue', async () => {
    const { s, i } = await withIssue();
    await prisma.attachment.createMany({
      data: Array.from({ length: ATTACHMENTS_PER_ISSUE }, (_, n) => ({
        organizationId: s.org.id,
        issueId: i.id,
        filename: `f${n}.png`,
        contentType: 'image/png',
        size: 1,
        storageKey: `orgs/x/${n}`,
      })),
    });
    const res = await upload(s, s.employee.client, i.id, 'one-more.png', PNG, 'image/png');
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('TOO_MANY_ATTACHMENTS');
  });

  it('writes an audit entry', async () => {
    const { s, i } = await withIssue();
    await attach(s, i.id);
    const log = await prisma.activityLog.findFirst({ where: { organizationId: s.org.id, action: 'attachment.added' } });
    expect(log?.resourceId).toBe(i.id);
  });
});

describe('downloading', () => {
  it('hands out a short-lived signed link, inline for images and as a download otherwise', async () => {
    const { s, i } = await withIssue();
    const img = await attach(s, i.id);
    const pdf = await attach(s, i.id, s.employee.client, 'spec.pdf', PDF, 'application/pdf');

    const a = await s.viewer.client.get(url(s, i.id, `/${img.id}/link`)).expect(200);
    expect(a.body.data.link.url).toContain('inline=true');
    expect(new Date(a.body.data.link.expiresAt).getTime()).toBeGreaterThan(Date.now());
    expect(new Date(a.body.data.link.expiresAt).getTime()).toBeLessThanOrEqual(Date.now() + 5 * 60_000 + 1000);
    const b = await s.viewer.client.get(url(s, i.id, `/${pdf.id}/link`)).expect(200);
    expect(b.body.data.link.url).toContain('inline=false');
    expect(b.body.data.link.url).toContain(encodeURIComponent('spec.pdf'));
  });

  it('redirects /content to the signed link, without caching it for long', async () => {
    const { s, i } = await withIssue();
    const a = await attach(s, i.id);
    const res = await s.other.client.get(url(s, i.id, `/${a.id}/content`)).redirects(0);
    expect(res.status).toBe(302);
    expect(res.headers.location).toMatch(/^https:\/\/files\.test\//);
    expect(res.headers['cache-control']).toBe('private, max-age=60');
  });

  it('gives no link to people who cannot see a private project', async () => {
    const s = await setup();
    const secret = await project(s, 'SEC', { visibility: 'private' });
    await s.owner.post(`${base(s)}/projects/${secret.id}/members`, { memberId: s.employee.membershipId }).expect(201);
    const i = await issue(s, secret.id);
    const a = await attach(s, i.id);

    for (const who of [s.other.client, s.viewer.client, s.manager.client]) {
      expect((await who.get(url(s, i.id))).status).toBe(404);
      expect((await who.get(url(s, i.id, `/${a.id}/link`))).status).toBe(404);
      expect((await who.get(url(s, i.id, `/${a.id}/content`)).redirects(0)).status).toBe(404);
      // A viewer may not write anywhere: refused by role (403), the same for any issue id.
      const write = who === s.viewer.client ? 403 : 404;
      expect((await who.delete(url(s, i.id, `/${a.id}`))).status).toBe(write);
      expect((await upload(s, who, i.id, 'x.png', PNG, 'image/png')).status).toBe(write);
    }
    expect((await s.employee.client.get(url(s, i.id, `/${a.id}/link`))).status).toBe(200);
    expect((await s.admin.client.get(url(s, i.id, `/${a.id}/link`))).status).toBe(200);
  });

  it('answers 404 for another organization, even with the right ids', async () => {
    const { s, i } = await withIssue();
    const a = await attach(s, i.id);
    const stranger = await signedInClient('stranger@example.com', 'Sam Stranger');
    const theirs = await createOrg(stranger, 'Elsewhere');
    const own = `/organizations/${theirs.id}/issues/${i.id}/attachments`;
    for (const path of [url(s, i.id), url(s, i.id, `/${a.id}/link`), url(s, i.id, `/${a.id}/content`), own, `${own}/${a.id}/link`]) {
      expect((await stranger.get(path).redirects(0)).status).toBe(404);
    }
    expect((await stranger.delete(url(s, i.id, `/${a.id}`))).status).toBe(404);
    expect((await stranger.delete(`${own}/${a.id}`)).status).toBe(404);
    expect((await upload(s, stranger, i.id, 'x.png', PNG, 'image/png')).status).toBe(404);
    expect((await rawPost(stranger, `${own}?filename=x.png`, PNG, 'image/png')).status).toBe(404);
  });

  it('refuses an attachment id from another issue, a malformed id and a deleted file', async () => {
    const { s, p, i } = await withIssue();
    const j = await issue(s, p.id, 'Second');
    const onJ = await attach(s, j.id);
    expect((await s.owner.get(url(s, i.id, `/${onJ.id}/link`))).status).toBe(404);
    expect((await s.owner.get(url(s, i.id, '/not-a-uuid/link'))).status).toBe(404);
    await s.owner.delete(url(s, j.id, `/${onJ.id}`)).expect(200);
    expect((await s.owner.get(url(s, j.id, `/${onJ.id}/link`))).status).toBe(404);
  });
});

describe('deleting', () => {
  it('lets the uploader, an admin and the project manager remove a file; nobody else', async () => {
    const { s, p, i } = await withIssue();
    await s.owner.patch(`${base(s)}/projects/${p.id}`, { managerId: s.manager.membershipId }).expect(200);
    const mine = await attach(s, i.id);
    expect((await s.other.client.delete(url(s, i.id, `/${mine.id}`))).status).toBe(403);
    expect((await s.viewer.client.delete(url(s, i.id, `/${mine.id}`))).status).toBe(403);
    expect((await s.employee.client.delete(url(s, i.id, `/${mine.id}`))).status).toBe(200);

    const b = await attach(s, i.id);
    expect((await s.admin.client.delete(url(s, i.id, `/${b.id}`))).status).toBe(200);
    const c = await attach(s, i.id);
    expect((await s.manager.client.delete(url(s, i.id, `/${c.id}`))).status).toBe(200);
    expect(await prisma.activityLog.count({ where: { action: 'attachment.deleted' } })).toBe(3);
  });

  it('reports who may delete, per file', async () => {
    const { s, i } = await withIssue();
    await attach(s, i.id, s.employee.client);
    const asOther = await s.other.client.get(url(s, i.id)).expect(200);
    expect(asOther.body.data.attachments[0].canDelete).toBe(false);
    const asUploader = await s.employee.client.get(url(s, i.id)).expect(200);
    expect(asUploader.body.data.attachments[0].canDelete).toBe(true);
  });

  it('keeps the row and the stored object, and the file disappears from the list', async () => {
    const { s, i } = await withIssue();
    const a = await attach(s, i.id);
    await s.employee.client.delete(url(s, i.id, `/${a.id}`)).expect(200);
    const row = await prisma.attachment.findUniqueOrThrow({ where: { id: a.id } });
    expect(row.deletedAt).not.toBeNull();
    expect(objects.has(row.storageKey)).toBe(true);
    expect((await s.owner.get(url(s, i.id)).expect(200)).body.data.attachments).toEqual([]);
    expect((await s.employee.client.delete(url(s, i.id, `/${a.id}`))).status).toBe(404);
  });
});

describe('images in comments', () => {
  const imageDoc = (attachmentId: string) => ({
    type: 'doc',
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'See ' }, { type: 'image', attrs: { attachmentId, alt: 'shot' } }] },
    ],
  });
  const commentsUrl = (s: S, id: string) => `${base(s)}/issues/${id}/comments`;

  it('keeps an image that is an image attachment of this issue', async () => {
    const { s, i } = await withIssue();
    const a = await attach(s, i.id);
    const res = await s.employee.client.post(commentsUrl(s, i.id), { body: imageDoc(a.id) }).expect(201);
    expect(JSON.stringify(res.body.data.comment.body)).toContain(a.id);
  });

  it('removes images that are not usable: another issue, not an image, deleted, or made up', async () => {
    const { s, p, i } = await withIssue();
    const j = await issue(s, p.id, 'Second');
    const elsewhere = await attach(s, j.id);
    const pdf = await attach(s, i.id, s.employee.client, 'spec.pdf', PDF, 'application/pdf');
    const deleted = await attach(s, i.id);
    await s.employee.client.delete(url(s, i.id, `/${deleted.id}`)).expect(200);

    for (const id of [elsewhere.id, pdf.id, deleted.id, '11111111-1111-4111-8111-111111111111']) {
      const res = await s.employee.client.post(commentsUrl(s, i.id), { body: imageDoc(id) }).expect(201);
      expect(JSON.stringify(res.body.data.comment.body)).not.toContain('"image"');
    }
  });

  it('refuses a body that is only an image that is not usable', async () => {
    const { s, i } = await withIssue();
    const only = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'image', attrs: { attachmentId: '11111111-1111-4111-8111-111111111111' } }] }] };
    const res = await s.employee.client.post(commentsUrl(s, i.id), { body: only });
    expect(res.status).toBe(422);
  });
});

describe('merging issues', () => {
  it('copies attachments to the target, points comment images at the copies, and shares the stored object', async () => {
    const { s, p, i } = await withIssue();
    const target = await issue(s, p.id, 'Target');
    const a = await attach(s, i.id);
    const gone = await attach(s, i.id, s.employee.client, 'old.png');
    await s.employee.client.delete(url(s, i.id, `/${gone.id}`)).expect(200);
    await s.employee.client
      .post(`${base(s)}/issues/${i.id}/comments`, {
        body: {
          type: 'doc',
          content: [{ type: 'paragraph', content: [{ type: 'image', attrs: { attachmentId: a.id, alt: 'shot' } }] }],
        },
      })
      .expect(201);

    await s.owner.post(`${base(s)}/issues/${i.id}/merge`, { into: target.key }).expect(200);

    const list = (await s.owner.get(url(s, target.id)).expect(200)).body.data.attachments as Att[];
    expect(list.map((x) => x.filename)).toEqual(['shot.png']);
    expect(list[0]!.id).not.toBe(a.id);
    const copy = await prisma.attachment.findUniqueOrThrow({ where: { id: list[0]!.id } });
    const original = await prisma.attachment.findUniqueOrThrow({ where: { id: a.id } });
    expect(copy.storageKey).toBe(original.storageKey);
    expect(copy.copiedFromId).toBe(a.id);

    // The merged comment's picture now points at the copy, so it still loads and survives an edit.
    const comments = (await s.owner.get(`${base(s)}/issues/${target.id}/comments`).expect(200)).body.data.items;
    expect(JSON.stringify(comments[0].body)).toContain(list[0]!.id);
    expect(JSON.stringify(comments[0].body)).not.toContain(a.id);
    expect((await s.owner.get(url(s, target.id, `/${list[0]!.id}/link`))).status).toBe(200);
  });

  it('keeps the storage object when one of two rows sharing it is deleted', async () => {
    const { s, p, i } = await withIssue();
    const target = await issue(s, p.id, 'Target');
    const a = await attach(s, i.id);
    await s.owner.post(`${base(s)}/issues/${i.id}/merge`, { into: target.key }).expect(200);
    const copy = (await s.owner.get(url(s, target.id)).expect(200)).body.data.attachments[0] as Att;
    await s.owner.delete(url(s, target.id, `/${copy.id}`)).expect(200);
    const original = await prisma.attachment.findUniqueOrThrow({ where: { id: a.id } });
    expect(objects.has(original.storageKey)).toBe(true);
    expect(removed).toEqual([]);
  });
});