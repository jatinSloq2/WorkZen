import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { issueRefs } from '../src/modules/chat/chat.cards';
import { makeIssue, privateProject, world, type World } from './accountability-helpers';
import { resetDatabase } from './helpers';

beforeEach(resetDatabase);

const doc = (content: object[]) => ({ type: 'doc', content: [{ type: 'paragraph', content }] });
const text = (value: string) => doc([{ type: 'text', text: value }]);
const naming = (memberId: string) =>
  doc([{ type: 'mention', attrs: { memberId, label: 'Someone' } }]);

async function directChat(w: World) {
  const res = await w.ann.client
    .post(`${w.base}/chat/direct`, { memberId: w.dan.membershipId })
    .expect(200);
  return `${w.base}/chat/conversations/${res.body.data.conversation.id}`;
}
const chatNotices = (memberId: string) =>
  prisma.notification.findMany({ where: { memberId, kind: 'chat' } });

describe('chat mentions and notifications', () => {
  it('notifies the other person once per unread stretch, without the text', async () => {
    const w = await world();
    const url = await directChat(w);
    await w.ann.client.post(`${url}/messages`, { body: text('secret words') }).expect(201);
    await w.ann.client.post(`${url}/messages`, { body: text('more') }).expect(201);
    const rows = await chatNotices(w.dan.membershipId);
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows)).not.toContain('secret words');
  });

  it('drops a mention of someone who cannot read the conversation', async () => {
    const w = await world();
    const url = await directChat(w);
    const res = await w.ann.client
      .post(`${url}/messages`, { body: naming(w.bob.membershipId) })
      .expect(201);
    expect(JSON.stringify(res.body.data.message.body)).not.toContain('"mention"');
    expect(await chatNotices(w.bob.membershipId)).toHaveLength(0);
  });
});

describe('chat reactions and cards', () => {
  it('lets only readers react, and shows nothing on a deleted message', async () => {
    const w = await world();
    const url = await directChat(w);
    const sent = await w.ann.client.post(`${url}/messages`, { body: text('hi') }).expect(201);
    const one = `${url}/messages/${sent.body.data.message.id}`;
    await w.bob.client.put(`${one}/reactions`, { emoji: '👍', on: true }).expect(404);
    await w.dan.client.put(`${one}/reactions`, { emoji: '👍', on: true }).expect(200);
    await w.dan.client.put(`${one}/reactions`, { emoji: '🎉', on: true }).expect(200);
    await w.ann.client.delete(one).expect(200);
    const page = await w.dan.client.get(`${url}/messages`).expect(200);
    expect(page.body.data.items[0]).toMatchObject({ reactions: [], file: null });
  });

  it('shows an issue card only to a reader who may see the issue', async () => {
    const w = await world();
    const url = await directChat(w);
    const sec = await privateProject(w);
    const issue = await makeIssue(w, sec.id, { title: 'Hidden plan' });
    const link = `https://example.com/w/x/issues/${issue.key}`;
    await w.ann.client.post(`${url}/messages`, { body: text(link) }).expect(201);
    const mine = await w.ann.client.get(`${url}/messages`).expect(200);
    const theirs = await w.dan.client.get(`${url}/messages`).expect(200);
    expect(mine.body.data.items[0].cards?.[0]?.title).toBe('Hidden plan');
    expect(JSON.stringify(theirs.body)).not.toContain('Hidden plan');
  });

  it('reads issue keys from links only, three at most', () => {
    expect(issueRefs('WEB-1 is not a link')).toEqual([]);
    expect(issueRefs('/issues/web-1 /issues/WEB-1 /issues/A-2 /issues/A-3 /issues/A-4')).toEqual([
      'WEB-1',
      'A-2',
      'A-3',
    ]);
  });
});
