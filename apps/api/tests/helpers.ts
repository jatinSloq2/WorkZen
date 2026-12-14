import request from 'supertest';
import { createApp } from '../src/app';
import { prisma } from '../src/lib/prisma';
import { mailbox } from './fake-queues';

export const ORIGIN = 'http://localhost:3000';
export const PASSWORD = 'correct horse battery';

export const app = createApp({ rateLimit: { enabled: false, store: 'memory' } });

export async function resetDatabase() {
  await prisma.session.deleteMany();
  await prisma.emailVerification.deleteMany();
  await prisma.passwordReset.deleteMany();
  await prisma.user.deleteMany();
  mailbox.length = 0;
}

/** A supertest agent that sends the Origin header a browser would. */
export function client(testApp = app) {
  const agent = request.agent(testApp);
  const origin = { Origin: ORIGIN };
  return {
    agent,
    get: (path: string) => agent.get(`/api/v1${path}`),
    post: (path: string, body?: object) =>
      agent
        .post(`/api/v1${path}`)
        .set(origin)
        .send(body ?? {}),
    patch: (path: string, body?: object) =>
      agent
        .patch(`/api/v1${path}`)
        .set(origin)
        .send(body ?? {}),
  };
}

export function lastEmailTo(email: string) {
  return [...mailbox].reverse().find((m) => m.to === email);
}

export function tokenFrom(email: { text: string } | undefined) {
  const match = email?.text.match(/token=([^\s&]+)/);
  if (!match?.[1]) throw new Error('No token link found in email');
  return decodeURIComponent(match[1]);
}

export async function registerAndVerify(email = 'ada@example.com', name = 'Ada Lovelace') {
  const c = client();
  await c.post('/auth/register', { name, email, password: PASSWORD }).expect(201);
  await c.post('/auth/verify-email', { token: tokenFrom(lastEmailTo(email)) }).expect(200);
  return { email, name };
}

export async function signedInClient(email = 'ada@example.com') {
  await registerAndVerify(email);
  const c = client();
  await c.post('/auth/login', { email, password: PASSWORD }).expect(200);
  return c;
}
