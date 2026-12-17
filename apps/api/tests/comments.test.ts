import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import {
  activityActions,
  addMember,
  createOrg,
  resetDatabase, resetKeepingUsers,
  signedInClient,
} from './helpers';

// The accounts of this file are made once and reused; every test still gets fresh workspaces.
beforeAll(resetDatabase);
beforeEach(resetKeepingUsers);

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

const base = (s: S) => `/organizations/${s.org.id}`;
const para = (text: string, marks?: object[]) => ({
  type: 'paragraph',
  content: [{ type: 'text', text, ...(marks ? { marks } : {}) }],
});
const doc = (...blocks: object[]) => ({ type: 'doc', content: blocks });
const say = (text: string) => doc(para(text));

type Comment = {
  id: string;
  parentId: string | null;
  deleted: boolean;
  edited: boolean;
  copiedFrom: string | null;
  author: { id: string; name: string } | null;
  body: { content: { content?: { text?: string }[] }[] } | null;
  access: { canEdit: boolean; canDelete: boolean; canReply: boolean };
  replies: Comment[];
};

async function project(s: S, key = 'WEB', extra: object = {}) {
  const res = await s.owner
    .post(`${base(s)}/projects`, { key, name: `Project ${key}`, ...extra })
    .expect(201);
  return res.body.data.project as { id: string; key: string };
}
async function issue(s: S, projectId: string, title = 'An issue') {
  const res = await s.owner.post(`${base(s)}/issues`, { projectId, title }).expect(201);
  return res.body.data.issue as { id: string; key: string };
}
const url = (s: S, issueId: string, rest = '') => `${base(s)}/issues/${issueId}/comments${rest}`;

const comment = (
  s: S,
  issueId: string,
  who: Awaited<ReturnType<typeof signedInClient>>,
  body: object,
  parentId?: string,
) => who.post(url(s, issueId), { body, ...(parentId ? { parentId } : {}) });
const text = (c: Comment) => c.body?.content[0]?.content?.[0]?.text;

async function withIssue() {
  const s = await setup();
  const p = await project(s);
  const i = await issue(s, p.id);
  return { s, p, i };
}

describe('writing comments', () => {
  it('lets owners, admins, managers, team leads and employees comment, but not viewers', async () => {
    const { s, i } = await withIssue();
    for (const who of [s.owner, s.admin.client, s.manager.client, s.employee.client]) {
      await comment(s, i.id, who, say('Hello')).then((r) => expect(r.status).toBe(201));
    }
    const refused = await comment(s, i.id, s.viewer.client, say('Hello'));
    expect(refused.status).toBe(403);
  });

  it('lets a viewer read comments', async () => {
    const { s, i } = await withIssue();
    await comment(s, i.id, s.employee.client, say('Readable')).then((r) => expect(r.status).toBe(201));
    const res = await s.viewer.client.get(url(s, i.id)).expect(200);
    expect(res.body.data.total).toBe(1);
    expect(text(res.body.data.items[0])).toBe('Readable');
  });

  it('works by issue key as well as by id', async () => {
    const { s, i } = await withIssue();
    const res = await comment(s, i.key, s.employee.client, say('By key'));
    expect(res.status).toBe(201);
    expect(res.body.data.comment.issueId).toBe(i.id);
  });

  it('refuses an empty body and a body that is not a document', async () => {
    const { s, i } = await withIssue();
    for (const body of [say('   '), doc(), 'hello', null, { type: 'paragraph' }]) {
      const res = await comment(s, i.id, s.employee.client, body as object);
      expect(res.status).toBe(422);
      expect(res.body.errors.body).toBeDefined();
    }
  });

  it('refuses writing on an archived project and on a merged issue', async () => {
    const { s, p, i } = await withIssue();
    const target = await issue(s, p.id, 'Target');
    await s.owner.post(`${base(s)}/issues/${i.id}/merge`, { into: target.key }).expect(200);
    const merged = await comment(s, i.id, s.owner, say('Too late'));
    expect(merged.status).toBe(409);

    await s.owner.post(`${base(s)}/projects/${p.id}/archive`).expect(200);
    const archived = await comment(s, target.id, s.owner, say('Archived'));
    expect(archived.status).toBe(409);
  });

  it('records who wrote it and writes an audit entry', async () => {
    const { s, i } = await withIssue();
    const res = await comment(s, i.id, s.employee.client, say('Mine'));
    expect(res.body.data.comment.author.id).toBe(s.employee.membershipId);
    expect(await activityActions(s.org.id)).toContain('comment.created');
  });

  it('subscribes the author to the issue', async () => {
    const { s, i } = await withIssue();
    await comment(s, i.id, s.employee.client, say('Following')).then((r) => expect(r.status).toBe(201));
    const subs = await prisma.issueSubscription.findMany({ where: { issueId: i.id } });
    expect(subs.map((x) => [x.memberId, x.reason])).toEqual([[s.employee.membershipId, 'commenter']]);
  });
});

describe('replies', () => {
  it('allows one level of threading', async () => {
    const { s, i } = await withIssue();
    const top = (await comment(s, i.id, s.owner, say('Top'))).body.data.comment as Comment;
    const reply = await comment(s, i.id, s.employee.client, say('Reply'), top.id);
    expect(reply.status).toBe(201);
    expect(reply.body.data.comment.parentId).toBe(top.id);

    const deeper = await comment(s, i.id, s.other.client, say('Deeper'), reply.body.data.comment.id);
    expect(deeper.status).toBe(422);
    expect(deeper.body.errors.parentId).toBeDefined();
  });

  it('shows replies under their comment, oldest first, and flags what the caller may do', async () => {
    const { s, i } = await withIssue();
    const top = (await comment(s, i.id, s.owner, say('Top'))).body.data.comment as Comment;
    await comment(s, i.id, s.employee.client, say('One'), top.id);
    await comment(s, i.id, s.other.client, say('Two'), top.id);
    const res = await s.employee.client.get(url(s, i.id)).expect(200);
    const [item] = res.body.data.items as Comment[];
    expect(res.body.data.total).toBe(1);
    expect(item!.replies.map(text)).toEqual(['One', 'Two']);
    expect(item!.access.canReply).toBe(true);
    expect(item!.replies[0]!.access.canReply).toBe(false);
    expect(item!.replies[0]!.access.canEdit).toBe(true);
    expect(item!.replies[1]!.access.canEdit).toBe(false);
  });

  it('refuses a parent from another issue', async () => {
    const { s, p, i } = await withIssue();
    const j = await issue(s, p.id, 'Second');
    const onJ = (await comment(s, j.id, s.owner, say('Elsewhere'))).body.data.comment as Comment;
    const res = await comment(s, i.id, s.owner, say('Cross-thread'), onJ.id);
    expect(res.status).toBe(422);
  });

  it('refuses a reply to a deleted comment', async () => {
    const { s, i } = await withIssue();
    const top = (await comment(s, i.id, s.owner, say('Top'))).body.data.comment as Comment;
    await s.owner.delete(url(s, i.id, `/${top.id}`)).expect(200);
    const res = await comment(s, i.id, s.employee.client, say('Late'), top.id);
    expect(res.status).toBe(409);
  });
});

describe('editing and history', () => {
  it('lets only the author edit, even an admin or owner is refused', async () => {
    const { s, i } = await withIssue();
    const c = (await comment(s, i.id, s.employee.client, say('Original'))).body.data.comment as Comment;
    for (const who of [s.owner, s.admin.client, s.other.client]) {
      const res = await who.patch(url(s, i.id, `/${c.id}`), { body: say('Hijacked') });
      expect(res.status).toBe(403);
    }
    const mine = await s.employee.client.patch(url(s, i.id, `/${c.id}`), { body: say('Fixed') });
    expect(mine.status).toBe(200);
    expect(mine.body.data.comment.edited).toBe(true);
  });

  it('keeps every version, with who and when', async () => {
    const { s, i } = await withIssue();
    const c = (await comment(s, i.id, s.employee.client, say('v1'))).body.data.comment as Comment;
    const edit = (t: string) => s.employee.client.patch(url(s, i.id, `/${c.id}`), { body: say(t) }).expect(200);
    await edit('v2');
    await edit('v3');

    const res = await s.viewer.client.get(url(s, i.id, `/${c.id}/history`)).expect(200);
    const versions = res.body.data.versions as {
      version: number;
      current: boolean;
      editor: { name: string };
      body: { content: { content: { text: string }[] }[] };
    }[];
    expect(versions.map((v) => v.body.content[0]!.content[0]!.text)).toEqual(['v1', 'v2', 'v3']);
    expect(versions.map((v) => v.current)).toEqual([false, false, true]);
    expect(versions.every((v) => v.editor.name === 'Eli Employee')).toBe(true);
    expect(await prisma.commentEdit.count({ where: { commentId: c.id } })).toBe(2);
    expect(await activityActions(s.org.id)).toContain('comment.edited');
  });

  it('does not add history when the text did not change', async () => {
    const { s, i } = await withIssue();
    const c = (await comment(s, i.id, s.employee.client, say('Same'))).body.data.comment as Comment;
    await s.employee.client.patch(url(s, i.id, `/${c.id}`), { body: say('Same') }).expect(200);
    expect(await prisma.commentEdit.count({ where: { commentId: c.id } })).toBe(0);
    const row = await prisma.comment.findUniqueOrThrow({ where: { id: c.id } });
    expect(row.editedAt).toBeNull();
  });

  it('keeps one history entry per edit when two edits arrive at the same moment', async () => {
    const { s, i } = await withIssue();
    const c = (await comment(s, i.id, s.employee.client, say('Start'))).body.data.comment as Comment;
    const results = await Promise.all(
      ['A', 'B'].map((t) => s.employee.client.patch(url(s, i.id, `/${c.id}`), { body: say(t) })),
    );
    const statuses = results.map((r) => r.status).sort();
    const row = await prisma.comment.findUniqueOrThrow({ where: { id: c.id } });
    const edits = await prisma.commentEdit.count({ where: { commentId: c.id } });
    // Either both applied one after the other, or one was refused. Never an edit without a snapshot.
    expect(edits).toBe(row.editCount);
    expect(statuses.every((x) => x === 200 || x === 409)).toBe(true);
  });

  it('refuses editing a deleted comment', async () => {
    const { s, i } = await withIssue();
    const c = (await comment(s, i.id, s.employee.client, say('Gone soon'))).body.data.comment as Comment;
    await s.employee.client.delete(url(s, i.id, `/${c.id}`)).expect(200);
    const res = await s.employee.client.patch(url(s, i.id, `/${c.id}`), { body: say('Back') });
    expect(res.status).toBe(409);
    expect((await s.employee.client.get(url(s, i.id, `/${c.id}/history`))).status).toBe(404);
  });
});

describe('deleting', () => {
  it('lets the author, an admin and the project manager delete; nobody else', async () => {
    const { s, p, i } = await withIssue();
    await s.owner.patch(`${base(s)}/projects/${p.id}`, { managerId: s.manager.membershipId }).expect(200);
    const make = async () =>
      (await comment(s, i.id, s.employee.client, say('Delete me'))).body.data.comment as Comment;

    const a = await make();
    expect((await s.other.client.delete(url(s, i.id, `/${a.id}`))).status).toBe(403);
    expect((await s.viewer.client.delete(url(s, i.id, `/${a.id}`))).status).toBe(403);
    expect((await s.employee.client.delete(url(s, i.id, `/${a.id}`))).status).toBe(200);

    const b = await make();
    expect((await s.admin.client.delete(url(s, i.id, `/${b.id}`))).status).toBe(200);
    const c = await make();
    expect((await s.manager.client.delete(url(s, i.id, `/${c.id}`))).status).toBe(200);
    expect(await activityActions(s.org.id)).toContain('comment.deleted');
  });

  it('does not let a manager of another project delete', async () => {
    const { s, i } = await withIssue(); // the manager runs no project
    const c = (await comment(s, i.id, s.employee.client, say('Mine'))).body.data.comment as Comment;
    expect((await s.manager.client.delete(url(s, i.id, `/${c.id}`))).status).toBe(403);
  });

  it('keeps the row but hides the words, and the thread keeps its shape', async () => {
    const { s, i } = await withIssue();
    const top = (await comment(s, i.id, s.owner, say('Top secret'))).body.data.comment as Comment;
    await comment(s, i.id, s.employee.client, say('Reply stays'), top.id);
    await s.owner.delete(url(s, i.id, `/${top.id}`)).expect(200);

    const row = await prisma.comment.findUniqueOrThrow({ where: { id: top.id } });
    expect(row.deletedAt).not.toBeNull();
    const res = await s.employee.client.get(url(s, i.id)).expect(200);
    const [item] = res.body.data.items as Comment[];
    expect(item!.deleted).toBe(true);
    expect(item!.body).toBeNull();
    expect(JSON.stringify(res.body)).not.toContain('Top secret');
    expect(item!.replies.map(text)).toEqual(['Reply stays']);
  });

  it('drops a deleted comment with no live replies from the list', async () => {
    const { s, i } = await withIssue();
    const c = (await comment(s, i.id, s.owner, say('Bye'))).body.data.comment as Comment;
    await s.owner.delete(url(s, i.id, `/${c.id}`)).expect(200);
    const res = await s.owner.get(url(s, i.id)).expect(200);
    expect(res.body.data.items).toEqual([]);
    expect(res.body.data.total).toBe(0);
  });

  it('answers a second delete with 404', async () => {
    const { s, i } = await withIssue();
    const c = (await comment(s, i.id, s.owner, say('Once'))).body.data.comment as Comment;
    await s.owner.delete(url(s, i.id, `/${c.id}`)).expect(200);
    expect((await s.owner.delete(url(s, i.id, `/${c.id}`))).status).toBe(404);
  });
});

describe('mentions', () => {
  const mention = (memberId: string, label: string) => ({ type: 'mention', attrs: { memberId, label } });
  const withMention = (memberId: string, label: string) =>
    doc({ type: 'paragraph', content: [{ type: 'text', text: 'Hi ' }, mention(memberId, label)] });

  it('stores a mention of someone who can see the project, and follows them to the issue', async () => {
    const { s, i } = await withIssue();
    const res = await comment(s, i.id, s.owner, withMention(s.employee.membershipId, 'Eli Employee'));
    expect(res.status).toBe(201);
    const rows = await prisma.mention.findMany({ where: { commentId: res.body.data.comment.id } });
    expect(rows.map((r) => r.mentionedMemberId)).toEqual([s.employee.membershipId]);
    const sub = await prisma.issueSubscription.findFirst({
      where: { issueId: i.id, memberId: s.employee.membershipId },
    });
    expect(sub?.reason).toBe('mentioned');
  });

  it('turns a mention of someone who cannot see a private project into plain text', async () => {
    const s = await setup();
    const secret = await project(s, 'SEC', { visibility: 'private' });
    await s.owner.post(`${base(s)}/projects/${secret.id}/members`, { memberId: s.employee.membershipId }).expect(201);
    const i = await issue(s, secret.id);

    const res = await comment(s, i.id, s.employee.client, withMention(s.other.membershipId, 'Otto Other'));
    expect(res.status).toBe(201);
    const stored = JSON.stringify(res.body.data.comment.body);
    expect(stored).not.toContain('"type":"mention"');
    expect(stored).toContain('@Otto Other');
    expect(await prisma.mention.count({ where: { mentionedMemberId: s.other.membershipId } })).toBe(0);
    expect(await prisma.issueSubscription.count({ where: { memberId: s.other.membershipId } })).toBe(0);
  });

  it('ignores a made-up member id and a member of another organization', async () => {
    const { s, i } = await withIssue();
    const stranger = await signedInClient('stranger@example.com', 'Sam Stranger');
    const strangerOrg = await createOrg(stranger, 'Elsewhere');
    const foreign = await prisma.organizationMember.findFirstOrThrow({
      where: { organizationId: strangerOrg.id },
    });
    for (const id of [foreign.id, '11111111-1111-4111-8111-111111111111']) {
      const res = await comment(s, i.id, s.owner, withMention(id, 'Nobody'));
      expect(res.status).toBe(201);
      expect(JSON.stringify(res.body.data.comment.body)).not.toContain('"type":"mention"');
    }
    expect(await prisma.mention.count()).toBe(0);
  });

  it('updates mentions when a comment is edited, and removes them on delete', async () => {
    const { s, i } = await withIssue();
    const c = (await comment(s, i.id, s.owner, withMention(s.employee.membershipId, 'Eli'))).body.data
      .comment as Comment;
    await s.owner
      .patch(url(s, i.id, `/${c.id}`), { body: withMention(s.other.membershipId, 'Otto') })
      .expect(200);
    const after = await prisma.mention.findMany({ where: { commentId: c.id } });
    expect(after.map((r) => r.mentionedMemberId)).toEqual([s.other.membershipId]);
    await s.owner.delete(url(s, i.id, `/${c.id}`)).expect(200);
    expect(await prisma.mention.count({ where: { commentId: c.id } })).toBe(0);
  });
});

describe('unsafe content', () => {
  const dangerous = [
    doc(para('<script>alert(1)</script>')),
    doc(para('<img src=x onerror=alert(1)>')),
    doc({
      type: 'paragraph',
      content: [
        {
          type: 'text',
          text: 'click',
          marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }],
        },
      ],
    }),
    doc({
      type: 'paragraph',
      content: [
        {
          type: 'text',
          text: 'data',
          marks: [{ type: 'link', attrs: { href: 'data:text/html,<script>alert(1)</script>' } }],
        },
      ],
    }),
    doc({ type: 'script', content: [{ type: 'text', text: 'alert(1)' }] }, para('after')),
    doc({
      type: 'paragraph',
      attrs: { onclick: 'alert(1)', style: 'x' },
      content: [{ type: 'text', text: 'x', attrs: { onmouseover: 'alert(1)' } }],
    }),
    doc({ type: 'paragraph', content: [{ type: 'image', attrs: { src: 'https://evil.test/x.png' } }, { type: 'text', text: 'hi' }] }),
  ];

  // What a document is made of, apart from the words in it. Words may say anything, because they
  // are only ever shown as text. Everything else must be on the allow-list.
  const structureOf = (doc: unknown) => JSON.stringify(doc, (key, value) => (key === 'text' ? undefined : value));
  const UNSAFE = /javascript:|data:text|onerror|onclick|onmouseover|"script"|"iframe"|evil\.test|"image"/i;

  it('strips script and event-handler payloads on save', async () => {
    const { s, i } = await withIssue();
    for (const body of dangerous) {
      const res = await comment(s, i.id, s.employee.client, body);
      expect(res.status).toBe(201);
      expect(structureOf(res.body.data.comment.body)).not.toMatch(UNSAFE);
    }
    const rows = await prisma.comment.findMany({ where: { issueId: i.id } });
    expect(rows).toHaveLength(dangerous.length);
    for (const row of rows) expect(structureOf(row.body)).not.toMatch(UNSAFE);
  });

  it('keeps script text as harmless text and keeps safe links', async () => {
    const { s, i } = await withIssue();
    const res = await comment(
      s,
      i.id,
      s.employee.client,
      doc({
        type: 'paragraph',
        content: [
          { type: 'text', text: '<script>alert(1)</script> ' },
          { type: 'text', text: 'docs', marks: [{ type: 'link', attrs: { href: 'https://example.com/a' } }] },
        ],
      }),
    );
    const stored = JSON.stringify(res.body.data.comment.body);
    expect(stored).toContain('<script>alert(1)</script>');
    expect(stored).toContain('https://example.com/a');
  });

  it('cleans a stored document again on the way out', async () => {
    const { s, i } = await withIssue();
    const c = (await comment(s, i.id, s.employee.client, say('Fine'))).body.data.comment as Comment;
    // Simulate an old or hand-edited row.
    await prisma.comment.update({
      where: { id: c.id },
      data: {
        body: doc({
          type: 'paragraph',
          content: [
            { type: 'text', text: 'x', marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }] },
          ],
        }),
      },
    });
    const res = await s.owner.get(url(s, i.id)).expect(200);
    expect(JSON.stringify(res.body)).not.toContain('javascript:');
  });

  it('refuses a document that is far too large', async () => {
    const { s, i } = await withIssue();
    const res = await comment(s, i.id, s.employee.client, say('x'.repeat(30_000)));
    expect(res.status).toBe(422);
  });
});

describe('isolation', () => {
  it('hides every endpoint from another organization', async () => {
    const { s, i } = await withIssue();
    const c = (await comment(s, i.id, s.owner, say('Private to Acme'))).body.data.comment as Comment;
    const stranger = await signedInClient('stranger@example.com', 'Sam Stranger');
    const theirs = await createOrg(stranger, 'Elsewhere');

    // Through our organization's URL: a stranger is not a member, so everything is a 404.
    const mine = url(s, i.id);
    expect((await stranger.get(mine)).status).toBe(404);
    expect((await stranger.post(mine, { body: say('Hi') })).status).toBe(404);
    expect((await stranger.patch(`${mine}/${c.id}`, { body: say('Hi') })).status).toBe(404);
    expect((await stranger.delete(`${mine}/${c.id}`)).status).toBe(404);
    expect((await stranger.get(`${mine}/${c.id}/history`)).status).toBe(404);

    // Through their own organization's URL with our ids: the issue does not exist there.
    const crossed = `/organizations/${theirs.id}/issues/${i.id}/comments`;
    expect((await stranger.get(crossed)).status).toBe(404);
    expect((await stranger.post(crossed, { body: say('Hi') })).status).toBe(404);
    expect((await stranger.patch(`${crossed}/${c.id}`, { body: say('Hi') })).status).toBe(404);
    expect((await stranger.delete(`${crossed}/${c.id}`)).status).toBe(404);
    expect((await stranger.get(`${crossed}/${c.id}/history`)).status).toBe(404);

    const row = await prisma.comment.findUniqueOrThrow({ where: { id: c.id } });
    expect(row.deletedAt).toBeNull();
    expect(row.editCount).toBe(0);
  });

  it('refuses a comment id from another issue of the same organization', async () => {
    const { s, p, i } = await withIssue();
    const j = await issue(s, p.id, 'Second');
    const onJ = (await comment(s, j.id, s.owner, say('On J'))).body.data.comment as Comment;
    expect((await s.owner.patch(url(s, i.id, `/${onJ.id}`), { body: say('x') })).status).toBe(404);
    expect((await s.owner.delete(url(s, i.id, `/${onJ.id}`))).status).toBe(404);
    expect((await s.owner.get(url(s, i.id, `/${onJ.id}/history`))).status).toBe(404);
  });

  it('answers 404 on every endpoint for a private project the caller cannot see', async () => {
    const s = await setup();
    const secret = await project(s, 'SEC', { visibility: 'private' });
    await s.owner.post(`${base(s)}/projects/${secret.id}/members`, { memberId: s.employee.membershipId }).expect(201);
    const i = await issue(s, secret.id);
    const c = (await comment(s, i.id, s.employee.client, say('Members only'))).body.data.comment as Comment;

    for (const who of [s.other.client, s.viewer.client, s.manager.client]) {
      // A viewer may not write anywhere, so a write is refused by role (403) before the issue is
      // looked up. That answer is the same for any id, so it says nothing about this issue.
      const write = who === s.viewer.client ? 403 : 404;
      expect((await who.get(url(s, i.id))).status).toBe(404);
      expect((await who.post(url(s, i.id), { body: say('Hi') })).status).toBe(write);
      expect((await who.patch(url(s, i.id, `/${c.id}`), { body: say('Hi') })).status).toBe(write);
      expect((await who.delete(url(s, i.id, `/${c.id}`))).status).toBe(write);
      expect((await who.get(url(s, i.id, `/${c.id}/history`))).status).toBe(404);
    }
    // The viewer's refusal is identical for an issue that does not exist.
    const ghost = '00000000-0000-4000-8000-000000000000';
    expect((await s.viewer.client.post(url(s, ghost), { body: say('Hi') })).status).toBe(403);
    // Admins see private projects, and a member still can.
    expect((await s.admin.client.get(url(s, i.id))).status).toBe(200);
    expect((await s.employee.client.get(url(s, i.id))).status).toBe(200);
  });

  it('stops a person from reading comments once they lose access to a private project', async () => {
    const s = await setup();
    const secret = await project(s, 'SEC', { visibility: 'private' });
    await s.owner.post(`${base(s)}/projects/${secret.id}/members`, { memberId: s.employee.membershipId }).expect(201);
    const i = await issue(s, secret.id);
    await comment(s, i.id, s.owner, say('Hidden later')).then((r) => expect(r.status).toBe(201));
    await s.owner.delete(`${base(s)}/projects/${secret.id}/members/${s.employee.membershipId}`).expect(200);
    expect((await s.employee.client.get(url(s, i.id))).status).toBe(404);
  });

  it('refuses a malformed comment id without touching the database', async () => {
    const { s, i } = await withIssue();
    expect((await s.owner.patch(url(s, i.id, '/not-a-uuid'), { body: say('x') })).status).toBe(404);
    expect((await s.owner.delete(url(s, i.id, '/not-a-uuid'))).status).toBe(404);
  });
});

describe('merging issues', () => {
  it('copies live comments to the target with their threads, and leaves the original in place', async () => {
    const { s, p, i } = await withIssue();
    const target = await issue(s, p.id, 'Target');
    const top = (await comment(s, i.id, s.employee.client, say('Thread start'))).body.data.comment as Comment;
    await comment(s, i.id, s.other.client, say('Thread reply'), top.id);
    const gone = (await comment(s, i.id, s.owner, say('Deleted'))).body.data.comment as Comment;
    await s.owner.delete(url(s, i.id, `/${gone.id}`)).expect(200);

    await s.owner.post(`${base(s)}/issues/${i.id}/merge`, { into: target.key }).expect(200);

    const res = await s.owner.get(url(s, target.id)).expect(200);
    const [item] = res.body.data.items as Comment[];
    expect(res.body.data.total).toBe(1);
    expect(text(item!)).toBe('Thread start');
    expect(item!.replies.map(text)).toEqual(['Thread reply']);
    expect(item!.copiedFrom).toBe(i.key);
    expect(item!.author?.name).toBe('Eli Employee');
    expect(JSON.stringify(res.body)).not.toContain('Deleted');
    expect(await prisma.comment.count({ where: { issueId: i.id } })).toBe(3);
    expect(await prisma.mention.count()).toBe(0);
  });
});