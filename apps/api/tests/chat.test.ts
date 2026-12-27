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
  it('gives an existing team a chat for its members, owners and admins', async () => {
    const w = await world();
    expect((await conversations(w, w.ann.client)).map((c) => c.title).sort()).toEqual(['Alpha', 'Website']);
    const id = await teamChat(w);
    await say(w, id, w.ann.client);
    for (const who of [w.bob.client, w.dan.client]) {
      await who.get(url(w, id)).expect(404);
      await who.get(url(w, id, '/messages')).expect(404);
      await who.post(url(w, id, '/messages'), { body: doc('x') }).expect(404);
      await who.get(`${chat(w)}/teams/${w.team.id}`).expect(404);
    }
    await w.owner.get(url(w, id, '/messages')).expect(200);
    await say(w, id, w.owner);
    await w.admin.client.get(url(w, id, '/messages')).expect(200);
  });

  it('keeps history for someone who leaves the team, read only and only up to then', async () => {
    const w = await world();
    const id = await teamChat(w);
    await say(w, id, w.ann.client, 'before Bob');
    await addToTeam(w, w.bob);
    expect(await unread(w, w.bob.client)).toBe(0);
    await say(w, id, w.ann.client, 'with Bob');
    expect(await unread(w, w.bob.client)).toBe(1);

    await w.owner.delete(`${w.base}/teams/${w.team.id}/members/${w.bob.membershipId}`).expect(200);
    await say(w, id, w.ann.client, 'after Bob');
    const page = (await w.bob.client.get(url(w, id, '/messages')).expect(200)).body.data;
    expect(page.items).toHaveLength(2);
    expect(JSON.stringify(page)).not.toContain('after Bob');
    const info = (await w.bob.client.get(url(w, id)).expect(200)).body.data.conversation;
    expect(info).toMatchObject({ status: 'left', canPost: false, unread: 0 });
    await w.bob.client.post(url(w, id, '/messages'), { body: doc('x') }).expect(409);
    expect(await unread(w, w.bob.client)).toBe(0);
  });

  it('removes access when someone leaves the workspace, keeping their messages', async () => {
    const w = await world();
    const id = await teamChat(w);
    await say(w, id, w.ann.client);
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

  it('keeps the messages when the team is deleted', async () => {
    const w = await world();
    const id = await teamChat(w);
    await say(w, id, w.ann.client, 'keep me');
    await w.owner.delete(`${w.base}/teams/${w.team.id}`).expect(200);
    for (const who of [w.ann.client, w.owner, w.admin.client]) {
      const info = (await who.get(url(w, id)).expect(200)).body.data.conversation;
      expect(info).toMatchObject({ title: 'Alpha', status: 'closed', canPost: false });
      const page = await who.get(url(w, id, '/messages')).expect(200);
      expect(JSON.stringify(page.body)).toContain('keep me');
    }
    await w.ann.client.post(url(w, id, '/messages'), { body: doc('x') }).expect(409);
    await w.bob.client.get(url(w, id)).expect(404);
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
    const row = (await conversations(w, w.bob.client)).find((c) => c.id === id);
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

  it('lets only the author edit and delete, for 15 minutes, leaving a marker', async () => {
    const w = await world();
    const id = await teamChat(w);
    const m = await say(w, id, w.ann.client, 'secret words');
    const one = url(w, id, `/messages/${m.id}`);
    await w.lead.client.patch(one, { body: doc('x') }).expect(403);
    await w.lead.client.delete(one).expect(403);
    await w.ann.client.patch(one, { body: doc('edited') }).expect(200);
    await w.owner.delete(one).expect(403);
    await w.ann.client.delete(one).expect(200);
    const old = await say(w, id, w.ann.client, 'old');
    const late = url(w, id, `/messages/${old.id}`);
    await prisma.chatMessage.update({
      where: { id: old.id },
      data: { createdAt: new Date(Date.now() - 16 * 60_000) },
    });
    await w.ann.client.patch(late, { body: doc('late') }).expect(403);
    await w.ann.client.delete(late).expect(403);
    const row = await prisma.chatMessage.findUniqueOrThrow({ where: { id: m.id } });
    // Kept in the database, never returned.
    expect(row.bodyText).toBe('edited');
    const page = await w.lead.client.get(url(w, id, '/messages')).expect(200);
    expect(page.body.data.items[0]).toMatchObject({ deleted: true, body: null });
    expect(JSON.stringify(page.body)).not.toContain('edited');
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

  it('pushes the message, built for each reader, to current members only', async () => {
    const w = await world();
    const id = await teamChat(w);
    await say(w, id, w.ann.client, 'live hello');
    // The queue carries ids only; the text is read when it is delivered.
    expect(JSON.stringify(chatPushes[0])).not.toContain('live hello');
    const sent: { room: string; payload: unknown }[] = [];
    await deliverChatPush(
      { to: (room) => ({ emit: (_e, payload) => sent.push({ room, payload }) }) },
      chatPushes[0]!,
    );
    const owner = await prisma.organizationMember.findFirstOrThrow({
      where: { organizationId: w.org.id, role: 'owner' },
    });
    expect(sent.map((s) => s.room).sort()).toEqual(
      [w.ann.userId, w.lead.userId, owner.userId, w.admin.userId].map((u) => `user:${u}`).sort(),
    );
    const to = (userId: string) => sent.find((s) => s.room === `user:${userId}`)!.payload;
    expect(to(w.ann.userId)).toMatchObject({ created: true, message: { mine: true } });
    expect(to(w.lead.userId)).toMatchObject({
      counts: true,
      message: { mine: false, editableUntil: null },
    });
    expect(JSON.stringify(to(w.lead.userId))).toContain('live hello');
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

describe('channels', () => {
  const create = async (w: World, visibility: 'public' | 'private', name = 'Plans') =>
    (await w.manager.client.post(`${chat(w)}/channels`, { name, visibility }).expect(201)).body.data
      .conversation.id as string;
  const addTo = (w: World, id: string, who: Person) =>
    w.manager.client.post(url(w, id, '/members'), { memberId: who.membershipId }).expect(200);

  it('keeps a private channel to its members, whatever their role', async () => {
    const w = await world();
    const id = await create(w, 'private');
    for (const who of [w.owner, w.admin.client, w.ann.client]) {
      await who.get(url(w, id)).expect(404);
    }
    await w.ann.client.post(url(w, id, '/join')).expect(404);
    const listed = await w.ann.client.get(`${chat(w)}/channels`).expect(200);
    expect(listed.body.data.channels).toEqual([]);
    await w.ann.client.post(`${chat(w)}/channels`, { name: 'x', visibility: 'private' }).expect(403);
  });

  it('lets people join a public channel and keeps their history when removed', async () => {
    const w = await world();
    const id = await create(w, 'public');
    await w.ann.client.get(url(w, id)).expect(404);
    await w.ann.client.post(url(w, id, '/join')).expect(200);
    await say(w, id, w.ann.client, 'mine');
    await w.ann.client.post(url(w, id, '/archive')).expect(403);
    await w.manager.client.delete(url(w, id, `/members/${w.ann.membershipId}`)).expect(200);
    await say(w, id, w.manager.client, 'later');
    const page = await w.ann.client.get(url(w, id, '/messages')).expect(200);
    expect(page.body.data.items).toHaveLength(1);
    await w.ann.client.post(url(w, id, '/messages'), { body: doc('x') }).expect(409);
  });

  it('stops writing once archived and keeps the messages', async () => {
    const w = await world();
    const id = await create(w, 'private');
    await addTo(w, id, w.ann);
    await say(w, id, w.ann.client);
    await w.manager.client.post(url(w, id, '/archive')).expect(200);
    await w.ann.client.get(url(w, id, '/messages')).expect(200);
    await w.ann.client.post(url(w, id, '/messages'), { body: doc('x') }).expect(409);
  });

  it('keeps a private project channel to the people who can open the project', async () => {
    const w = await world();
    await w.owner.patch(`${w.base}/projects/${w.web.id}`, { visibility: 'private' }).expect(200);
    const open = `${chat(w)}/projects/${w.web.id}`;
    const id = (await w.ann.client.get(open).expect(200)).body.data.conversation.id as string;
    await w.dan.client.get(open).expect(404);
    await w.dan.client.get(url(w, id)).expect(404);
    await w.owner.delete(`${w.base}/projects/${w.web.id}/members/${w.ann.membershipId}`).expect(200);
    await w.ann.client.get(url(w, id)).expect(404);
  });
});

describe('quoted replies', () => {
  const reply = async (w: World, id: string, who: Client, replyToId: string, text = 'answer') =>
    (await who.post(url(w, id, '/messages'), { body: doc(text), replyToId }).expect(201)).body.data
      .message;
  const items = async (w: World, id: string, who: Client) =>
    (await who.get(url(w, id, '/messages')).expect(200)).body.data.items;

  it('shows replies in the one list, with the quoted message, at any depth', async () => {
    const w = await world();
    const id = await teamChat(w);
    const first = await say(w, id, w.ann.client, 'question');
    const second = await reply(w, id, w.lead.client, first.id);
    const third = await reply(w, id, w.ann.client, second.id, 'thanks');
    const list = await items(w, id, w.ann.client);
    expect(list.map((m: { id: string }) => m.id)).toEqual([first.id, second.id, third.id]);
    expect(list[0].replyTo).toBeNull();
    expect(list[1].replyTo).toMatchObject({ id: first.id, text: 'question', mine: true });
    expect(list[2].replyTo).toMatchObject({ id: second.id, text: 'answer', deleted: false });
  });

  it('never quotes a message from another conversation', async () => {
    const w = await world();
    const id = await teamChat(w);
    const hidden = await say(w, id, w.ann.client, 'team only');
    const project = (await w.ann.client.get(`${chat(w)}/projects/${w.web.id}`).expect(200)).body
      .data.conversation.id as string;
    const mine = await direct(w, w.bob.client, w.dan);
    for (const [who, target] of [
      [w.ann.client, project],
      [w.bob.client, mine],
    ] as const) {
      await who
        .post(url(w, target, '/messages'), { body: doc('x'), replyToId: hidden.id })
        .expect(404);
    }
    expect(await items(w, mine, w.bob.client)).toEqual([]);
  });

  it('never returns the text of a deleted message in a quote or a preview', async () => {
    const w = await world();
    const id = await teamChat(w);
    const first = await say(w, id, w.ann.client, 'secret words');
    const second = await reply(w, id, w.lead.client, first.id);
    await w.ann.client.delete(url(w, id, `/messages/${first.id}`)).expect(200);
    const list = await items(w, id, w.lead.client);
    expect(list[1].replyTo).toMatchObject({ deleted: true, text: null });
    expect(JSON.stringify(list)).not.toContain('secret');
    await w.lead.client
      .post(url(w, id, '/messages'), { body: doc('x'), replyToId: first.id })
      .expect(404);

    await w.lead.client.delete(url(w, id, `/messages/${second.id}`)).expect(200);
    expect((await items(w, id, w.ann.client))[1]).toMatchObject({ deleted: true, replyTo: null });
    const rows = await conversations(w, w.ann.client);
    expect(rows.find((c) => c.id === id)).toMatchObject({ lastMessage: { text: null } });
    expect(JSON.stringify(rows)).not.toContain('secret');
  });
});

describe('the conversation list and members', () => {
  it('previews only what the person may still read', async () => {
    const w = await world();
    const id = await teamChat(w);
    await addToTeam(w, w.bob);
    await say(w, id, w.ann.client, 'with Bob');
    await w.owner.delete(`${w.base}/teams/${w.team.id}/members/${w.bob.membershipId}`).expect(200);
    await say(w, id, w.ann.client, 'after Bob');
    const bobs = await conversations(w, w.bob.client);
    expect(bobs.find((c) => c.id === id)).toMatchObject({
      lastMessage: { text: 'with Bob', mine: false },
    });
    expect(JSON.stringify(bobs)).not.toContain('after Bob');
    const anns = await conversations(w, w.ann.client);
    expect(anns[0]).toMatchObject({ id, lastMessage: { text: 'after Bob', mine: true } });
    // Nor who is in the team now.
    await w.bob.client.get(url(w, id, '/members')).expect(404);
  });

  it('names the members to people who can read the conversation', async () => {
    const w = await world();
    const id = await teamChat(w);
    const names = async (who: Client, target: string) =>
      (await who.get(url(w, target, '/members')).expect(200)).body.data.members.map(
        (m: { name: string }) => m.name,
      );
    expect(await names(w.ann.client, id)).toEqual(['Ann Employee', 'Lena Lead']);
    const two = await direct(w, w.ann.client, w.bob);
    expect(await names(w.bob.client, two)).toEqual(['Ann Employee', 'Bob Employee']);
    await w.dan.client.get(url(w, id, '/members')).expect(404);
    await w.owner.get(url(w, two, '/members')).expect(404);
    await w.other.get(url(w, id, '/members')).expect(404);
  });
});

describe('sending again', () => {
  const clientId = '6f1c2a3e-9b47-4d0a-8c21-5e7f9a1b2c3d';

  it('posts a message once however often it is sent', async () => {
    const w = await world();
    const id = await teamChat(w);
    const send = () =>
      w.ann.client.post(url(w, id, '/messages'), { body: doc('once'), clientId }).expect(201);
    const first = (await send()).body.data.message;
    const again = (await send()).body.data.message;
    expect(again).toMatchObject({ id: clientId, seq: first.seq });
    expect(await prisma.chatMessage.count({ where: { conversationId: id } })).toBe(1);
  });

  it('gives nothing away when the id belongs to someone else’s message', async () => {
    const w = await world();
    const id = await teamChat(w);
    await w.ann.client
      .post(url(w, id, '/messages'), { body: doc('private words'), clientId })
      .expect(201);
    const elsewhere = await direct(w, w.bob.client, w.dan);
    for (const [who, target] of [
      [w.lead.client, id],
      [w.bob.client, elsewhere],
    ] as const) {
      const res = await who
        .post(url(w, target, '/messages'), { body: doc('x'), clientId })
        .expect(409);
      expect(JSON.stringify(res.body)).not.toContain('private words');
    }
    // The refused tries used up no sequence number.
    expect((await say(w, id, w.ann.client)).seq).toBe(2);
    expect((await say(w, elsewhere, w.bob.client)).seq).toBe(1);
  });

  it('names an edited or deleted message in the push, without its text', async () => {
    const w = await world();
    const id = await teamChat(w);
    const m = await say(w, id, w.ann.client, 'first');
    chatPushes.length = 0;
    await w.ann.client.patch(url(w, id, `/messages/${m.id}`), { body: doc('second') }).expect(200);
    await w.ann.client.delete(url(w, id, `/messages/${m.id}`)).expect(200);
    const push = { organizationId: w.org.id, conversationId: id, seq: m.seq, messageId: m.id };
    expect(chatPushes).toEqual([push, push]);
  });
});
