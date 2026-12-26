import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { prisma } from '../src/lib/prisma';
import { deliverChatPush } from '../src/modules/chat/chat.realtime';
import { world, type Client, type Person, type World } from './accountability-helpers';
import { chatPushes } from './fake-queues';
import { PASSWORD, client, resetDatabase } from './helpers';

beforeEach(async () => {
  await resetDatabase();
  chatPushes.length = 0;
});

const chat = (w: World) => `${w.base}/chat`;
const doc = (text: string) => ({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
});
const conversations = async (w: World, who: Client) =>
  (await who.get(`${chat(w)}/conversations`).expect(200)).body.data.conversations as {
    id: string;
    title: string;
    unread: number;
    canPost: boolean;
  }[];
const teamChat = async (w: World, who: Client = w.ann.client) =>
  (await who.get(`${chat(w)}/teams/${w.team.id}`).expect(200)).body.data.conversation.id as string;
const url = (w: World, id: string, rest = '') => `${chat(w)}/conversations/${id}${rest}`;
const say = async (w: World, id: string, who: Client, text = 'hello') =>
  (await who.post(url(w, id, '/messages'), { body: doc(text) }).expect(201)).body.data.message as {
    id: string;
    seq: number;
  };
const unread = async (w: World, who: Client) =>
  (await who.get(`${chat(w)}/unread`).expect(200)).body.data.unread as number;
const addToTeam = (w: World, who: Person) =>
  w.owner.post(`${w.base}/teams/${w.team.id}/members`, { memberId: who.membershipId }).expect(201);
const direct = async (w: World, from: Client, to: Person) =>
  (await from.post(`${chat(w)}/direct`, { memberId: to.membershipId }).expect(200)).body.data
    .conversation.id as string;

describe('team chat', () => {
  it('gives an existing team a chat for its members only, owners and admins included', async () => {
    const w = await world();
    expect((await conversations(w, w.ann.client)).map((c) => c.title)).toEqual(['Alpha']);
    const id = await teamChat(w);
    await say(w, id, w.ann.client);
    for (const who of [w.owner, w.admin.client, w.bob.client]) {
      expect(await conversations(w, who)).toEqual([]);
      await who.get(url(w, id)).expect(404);
      await who.get(url(w, id, '/messages')).expect(404);
      await who.post(url(w, id, '/messages'), { body: doc('x') }).expect(404);
      await who.get(`${chat(w)}/teams/${w.team.id}`).expect(404);
    }
  });

  it('follows the team at once when people are added, removed or leave the workspace', async () => {
    const w = await world();
    const id = await teamChat(w);
    await say(w, id, w.ann.client, 'before Bob');
    await addToTeam(w, w.bob);
    await w.bob.client.get(url(w, id, '/messages')).expect(200);
    // History from before they joined is readable but not counted as unread.
    expect(await unread(w, w.bob.client)).toBe(0);
    await say(w, id, w.ann.client, 'after Bob');
    expect(await unread(w, w.bob.client)).toBe(1);

    await w.owner
      .delete(`${w.base}/teams/${w.team.id}/members/${w.bob.membershipId}`)
      .expect(200);
    await w.bob.client.get(url(w, id, '/messages')).expect(404);
    expect(await unread(w, w.bob.client)).toBe(0);

    await w.owner.delete(`${w.base}/members/${w.ann.membershipId}`).expect(200);
    await w.ann.client.get(url(w, id)).expect(404);
    const page = await w.lead.client.get(url(w, id, '/messages')).expect(200);
    expect(page.body.data.items[0].authorName).toBeNull();
  });

  it('never crosses workspaces', async () => {
    const w = await world();
    const id = await teamChat(w);
    await w.other.get(url(w, id)).expect(404);
    await w.other
      .get(`/organizations/${w.otherOrg.id}/chat/conversations/${id}/messages`)
      .expect(404);
    await w.ann.client.post(`${chat(w)}/direct`, { memberId: crypto.randomUUID() }).expect(422);
  });

  it('lets a viewer read but not write', async () => {
    const w = await world();
    await addToTeam(w, w.viewer);
    const id = await teamChat(w, w.viewer.client);
    await say(w, id, w.ann.client);
    await w.viewer.client.get(url(w, id, '/messages')).expect(200);
    await w.viewer.client.post(url(w, id, '/messages'), { body: doc('x') }).expect(403);
    await w.viewer.client
      .post(`${chat(w)}/direct`, { memberId: w.ann.membershipId })
      .expect(403);
  });

  it('closes when the team is deleted', async () => {
    const w = await world();
    const id = await teamChat(w);
    await say(w, id, w.ann.client);
    await w.owner.delete(`${w.base}/teams/${w.team.id}`).expect(200);
    await w.ann.client.get(url(w, id)).expect(404);
  });
});

describe('direct messages', () => {
  it('is private to the two people and closes for writing when one leaves', async () => {
    const w = await world();
    const id = await direct(w, w.ann.client, w.bob);
    expect(await direct(w, w.bob.client, w.ann)).toBe(id);
    await say(w, id, w.ann.client);
    for (const who of [w.owner, w.admin.client, w.dan.client]) {
      await who.get(url(w, id, '/messages')).expect(404);
    }
    await w.owner.delete(`${w.base}/members/${w.ann.membershipId}`).expect(200);
    const [row] = await conversations(w, w.bob.client);
    expect(row).toMatchObject({ title: 'Former member', canPost: false });
    await w.bob.client.post(url(w, id, '/messages'), { body: doc('x') }).expect(409);
  });
});

describe('messages', () => {
  it('limits length and keeps only safe content', async () => {
    const w = await world();
    const id = await teamChat(w);
    await w.ann.client
      .post(url(w, id, '/messages'), { body: doc('a'.repeat(4001)) })
      .expect(422);
    await say(w, id, w.ann.client, 'a'.repeat(4000));
    const res = await w.ann.client
      .post(url(w, id, '/messages'), {
        body: {
          type: 'doc',
          content: [
            {
              type: 'paragraph',
              content: [
                {
                  type: 'text',
                  text: 'click',
                  marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }],
                },
                { type: 'image', attrs: { attachmentId: crypto.randomUUID() } },
              ],
            },
          ],
        },
      })
      .expect(201);
    expect(JSON.stringify(res.body.data.message.body)).not.toMatch(/javascript|image/);
  });

  it('pages by cursor', async () => {
    const w = await world();
    const id = await teamChat(w);
    for (let i = 1; i <= 35; i++) await say(w, id, w.ann.client, `m${i}`);
    const first = (await w.ann.client.get(url(w, id, '/messages')).expect(200)).body.data;
    expect(first.items).toHaveLength(30);
    const rest = (
      await w.ann.client.get(url(w, id, `/messages?before=${first.nextBefore}`)).expect(200)
    ).body.data;
    expect(rest.items.map((m: { seq: number }) => m.seq)).toEqual([1, 2, 3, 4, 5]);
    expect(rest.nextBefore).toBeNull();
  });

  it('lets only the author edit, for 15 minutes, and delete, leaving an empty marker', async () => {
    const w = await world();
    const id = await teamChat(w);
    const m = await say(w, id, w.ann.client, 'secret words');
    const one = url(w, id, `/messages/${m.id}`);
    await w.lead.client.patch(one, { body: doc('x') }).expect(403);
    await w.lead.client.delete(one).expect(403);
    await w.ann.client.patch(one, { body: doc('edited') }).expect(200);
    await prisma.chatMessage.update({
      where: { id: m.id },
      data: { createdAt: new Date(Date.now() - 16 * 60_000) },
    });
    await w.ann.client.patch(one, { body: doc('late') }).expect(403);
    await w.ann.client.delete(one).expect(200);
    const row = await prisma.chatMessage.findUniqueOrThrow({ where: { id: m.id } });
    expect(row.bodyText).toBe('');
    expect(JSON.stringify(row.body)).not.toContain('edited');
    const page = await w.lead.client.get(url(w, id, '/messages')).expect(200);
    expect(page.body.data.items[0]).toMatchObject({ deleted: true, body: null });
  });

  it('counts unread, moves the position only forward and leaves muted chats off the badge', async () => {
    const w = await world();
    const id = await teamChat(w);
    await say(w, id, w.ann.client);
    const second = await say(w, id, w.ann.client);
    expect(await unread(w, w.lead.client)).toBe(2);
    expect(await unread(w, w.ann.client)).toBe(0);
    await w.lead.client.put(url(w, id, '/mute'), { muted: true }).expect(200);
    expect(await unread(w, w.lead.client)).toBe(0);
    await w.lead.client.put(url(w, id, '/mute'), { muted: false }).expect(200);
    await w.lead.client.post(url(w, id, '/read'), { seq: second.seq }).expect(200);
    await w.lead.client.post(url(w, id, '/read'), { seq: 1 }).expect(200);
    expect(await unread(w, w.lead.client)).toBe(0);
  });

  it('pushes ids only, to current members only', async () => {
    const w = await world();
    const id = await teamChat(w);
    await say(w, id, w.ann.client, 'do not push me');
    const sent: { room: string; payload: unknown }[] = [];
    await deliverChatPush(
      { to: (room) => ({ emit: (_e, payload) => sent.push({ room, payload }) }) },
      chatPushes[0]!,
    );
    expect(sent.map((s) => s.room).sort()).toEqual(
      [`user:${w.ann.userId}`, `user:${w.lead.userId}`].sort(),
    );
    expect(sent[0]!.payload).toEqual({ organizationId: w.org.id, conversationId: id });
  });

  it('limits how fast one person can post', async () => {
    const w = await world();
    const id = await teamChat(w);
    const limited = client(createApp({ rateLimit: { enabled: true, store: 'memory' } }));
    await limited
      .post('/auth/login', { email: 'ann@example.com', password: PASSWORD })
      .expect(200);
    for (let i = 0; i < 30; i++) await say(w, id, limited);
    await limited.post(url(w, id, '/messages'), { body: doc('x') }).expect(429);
  });
});
