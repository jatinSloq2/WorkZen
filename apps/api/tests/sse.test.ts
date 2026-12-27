import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { prisma } from '../src/lib/prisma';
import { createSseHub, sseHub } from '../src/realtime/sse';
import { PASSWORD, client, resetDatabase, signedInClient } from './helpers';

beforeEach(resetDatabase);
afterEach(() => sseHub.closeAll());

const fake = () => {
  const written: string[] = [];
  return {
    written,
    res: {
      writableEnded: false,
      write: (s: string) => written.push(s),
      end() {
        this.writableEnded = true;
      },
    } as never,
  };
};

describe('event stream', () => {
  it('sends an event only to the person it is for', () => {
    const hub = createSseHub();
    const ann = fake();
    const bob = fake();
    hub.add('ann', ann.res);
    hub.add('bob', bob.res);
    hub.to('user:ann').emit('chat:changed', { conversationId: 'c1' });
    expect(ann.written).toEqual(['event: chat:changed\ndata: {"conversationId":"c1"}\n\n']);
    expect(bob.written).toEqual([]);
  });

  it('refuses a request without a session', async () => {
    await client(createApp()).get('/events').expect(401);
  });

  it('refuses a signed-out session', async () => {
    const ann = await signedInClient('ann@example.com', 'Ann');
    await prisma.session.updateMany({ data: { revokedAt: new Date() } });
    await ann.get('/events').expect(401);
  });

  it('opens a stream for a signed-in person', async () => {
    await signedInClient('ann@example.com', 'Ann');
    const server = createApp().listen(0);
    try {
      const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
      const login = await client(createApp())
        .post('/auth/login', { email: 'ann@example.com', password: PASSWORD })
        .expect(200);
      const cookie = String(login.headers['set-cookie']).split(';')[0]!;
      const abort = new AbortController();
      const res = await fetch(`${base}/events`, { headers: { cookie }, signal: abort.signal });
      expect(res.headers.get('content-type')).toContain('text/event-stream');
      const first = await res.body!.getReader().read();
      expect(new TextDecoder().decode(first.value)).toContain('retry:');
      abort.abort();
    } finally {
      sseHub.closeAll();
      server.closeAllConnections();
      server.close();
    }
  });
});
