import { beforeEach, describe, expect, it } from 'vitest';
import { presenceOf } from '../src/modules/chat/chat.receipts';
import { world, type Client, type World } from './accountability-helpers';
import { resetDatabase } from './helpers';

beforeEach(resetDatabase);

const doc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'hi' }] }] };

async function directChat(w: World) {
  const res = await w.ann.client
    .post(`${w.base}/chat/direct`, { memberId: w.dan.membershipId })
    .expect(200);
  return `${w.base}/chat/conversations/${res.body.data.conversation.id}`;
}
const page = async (who: Client, url: string) =>
  (await who.get(`${url}/messages`).expect(200)).body.data;

describe('message status', () => {
  it('moves from sent to delivered to read', async () => {
    const w = await world();
    const url = await directChat(w);
    const sent = await w.ann.client.post(`${url}/messages`, { body: doc }).expect(201);
    const seq = sent.body.data.message.seq as number;
    expect((await page(w.ann.client, url)).receipts).toEqual({ deliveredSeq: 0, readSeq: 0 });

    // Loading the app is enough to have received it.
    await w.dan.client.get(`${w.base}/chat/unread`).expect(200);
    expect((await page(w.ann.client, url)).receipts).toEqual({ deliveredSeq: seq, readSeq: 0 });

    await w.dan.client.post(`${url}/read`, { seq }).expect(200);
    expect((await page(w.ann.client, url)).receipts).toEqual({ deliveredSeq: seq, readSeq: seq });
  });

  it('treats a stale stream as offline', () => {
    const old = new Date(Date.now() - 5 * 60_000);
    expect(presenceOf({ online: true, lastSeenAt: old }).online).toBe(false);
    expect(presenceOf({ online: true, lastSeenAt: new Date() }).online).toBe(true);
    expect(presenceOf({ online: false, lastSeenAt: null }).lastSeenAt).toBeNull();
  });
});
