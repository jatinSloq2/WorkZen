import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { env } from '../src/config/env';
import { prisma } from '../src/lib/prisma';
import { google } from '../src/modules/auth/google.client';
import { world, type World } from './accountability-helpers';
import { app, resetDatabase } from './helpers';

beforeEach(resetDatabase);

const doc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'blue whale' }] }] };

async function directChat(w: World) {
  const res = await w.ann.client
    .post(`${w.base}/chat/direct`, { memberId: w.dan.membershipId })
    .expect(200);
  return `${w.base}/chat/conversations/${res.body.data.conversation.id}`;
}

describe('chat search and read by', () => {
  it('finds messages only for people in the conversation, and not deleted ones', async () => {
    const w = await world();
    const url = await directChat(w);
    const sent = await w.ann.client.post(`${url}/messages`, { body: doc }).expect(201);
    const find = async (who: World['ann']['client']) =>
      (await who.get(`${w.base}/chat/search?q=whale`).expect(200)).body.data as unknown[];
    expect(await find(w.dan.client)).toHaveLength(1);
    expect(await find(w.owner)).toHaveLength(0);

    const one = `${url}/messages/${sent.body.data.message.id}`;
    await w.dan.client.get(`${one}/read-by`).expect(404);
    const info = await w.ann.client.get(`${one}/read-by`).expect(200);
    expect(info.body.data.read).toHaveLength(0);

    await w.ann.client.delete(one).expect(200);
    expect(await find(w.dan.client)).toHaveLength(0);
  });
});

describe('google sign-in', () => {
  const real = google.profile;
  const before = { id: env.GOOGLE_CLIENT_ID, secret: env.GOOGLE_CLIENT_SECRET };
  beforeEach(() => {
    env.GOOGLE_CLIENT_ID = 'test-id';
    env.GOOGLE_CLIENT_SECRET = 'test-secret';
  });
  afterEach(() => {
    google.profile = real;
    env.GOOGLE_CLIENT_ID = before.id;
    env.GOOGLE_CLIENT_SECRET = before.secret;
  });

  async function signInAs(email: string) {
    google.profile = async () => ({ subject: `sub-${email}`, email, name: 'Gia' });
    const agent = request.agent(app);
    const start = await agent.get('/api/v1/auth/google/start').expect(302);
    const state = new URL(start.headers.location as string).searchParams.get('state')!;
    return agent.get(`/api/v1/auth/google/callback?code=abc&state=${state}`).expect(302);
  }

  it('creates a new account and signs in', async () => {
    const res = await signInAs('gia@example.com');
    expect(res.headers.location).toBe(`${env.WEB_ORIGIN}/`);
    expect(await prisma.externalIdentity.count()).toBe(1);
  });

  it('never links an existing account by email alone', async () => {
    const w = await world();
    expect(w.org.id).toBeTruthy();
    const owner = await prisma.user.findFirstOrThrow();
    const res = await signInAs(owner.email);
    expect(res.headers.location).toContain('google=confirm');
    expect(await prisma.externalIdentity.count()).toBe(0);
  });

  it('refuses a wrong state', async () => {
    const res = await request(app).get('/api/v1/auth/google/callback?code=abc&state=nope').expect(302);
    expect(res.headers.location).toContain('google=failed');
  });
});
