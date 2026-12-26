import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { isPublicAddress, resolver } from '../src/lib/safe-url';
import { deliverDue } from '../src/modules/webhooks/webhooks.deliver';
import { sign, transport } from '../src/modules/webhooks/webhooks.send';
import { makeIssue, privateProject, walk, world, type World } from './accountability-helpers';
import { lastEmailTo, resetDatabase } from './helpers';

const realSend = transport.send;
const realLookup = resolver.lookup;
let sent: { url: string; headers: Record<string, string>; body: string }[] = [];
let answer = 200;

beforeEach(async () => {
  await resetDatabase();
  sent = [];
  answer = 200;
  resolver.lookup = async () => [{ address: '93.184.216.34', family: 4 }];
  transport.send = async (url, headers, body) => {
    sent.push({ url, headers, body });
    return { status: answer, body: 'ok' };
  };
});
afterEach(() => {
  transport.send = realSend;
  resolver.lookup = realLookup;
});

async function subscribe(w: World, extra: object = {}) {
  await w.owner.put(`${w.base}/webhooks/settings`, { enabled: true }).expect(200);
  const res = await w.owner
    .post(`${w.base}/webhooks`, {
      name: 'Receiver',
      url: 'https://hooks.example.com/in',
      events: ['issue.created', 'issue.status_changed'],
      ...extra,
    })
    .expect(201);
  return res.body.data as { secret: string; webhook: { id: string } };
}
const later = () => new Date(Date.now() + 1000);

describe('address checks', () => {
  it('allows only public addresses', () => {
    for (const bad of ['127.0.0.1', '10.1.2.3', '172.20.0.1', '192.168.1.1', '169.254.169.254', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1']) {
      expect(isPublicAddress(bad), bad).toBe(false);
    }
    expect(isPublicAddress('93.184.216.34')).toBe(true);
    expect(isPublicAddress('2606:4700::1111')).toBe(true);
  });

  it('refuses internal and plain http webhook addresses', async () => {
    const w = await world();
    await subscribe(w);
    for (const url of ['http://example.com', 'https://127.0.0.1/x', 'https://[::1]/x', 'https://169.254.169.254/']) {
      await w.owner.post(`${w.base}/webhooks`, { name: 'x', url, events: ['issue.created'] }).expect(422);
    }
    resolver.lookup = async () => [{ address: '10.0.0.5', family: 4 }];
    await w.owner
      .post(`${w.base}/webhooks`, { name: 'x', url: 'https://inside.example.com', events: ['issue.created'] })
      .expect(422);
  });
});

describe('webhook delivery', () => {
  it('sends a signed event with no secret or description in it', async () => {
    const w = await world();
    const { secret } = await subscribe(w);
    const issue = await makeIssue(w, w.web.id, { description: 'do not send this' });
    await walk(w, issue.id, ['todo']);
    await deliverDue(later());
    expect(sent.map((s) => s.headers['x-workhuddle-event']).sort()).toEqual(['issue.created', 'issue.status_changed']);
    const first = sent[0]!;
    const [, t, v1] = /^t=(\d+),v1=([0-9a-f]+)$/.exec(first.headers['x-workhuddle-signature']!)!;
    expect(v1).toBe(sign(secret, Number(t), first.body));
    expect(first.body).not.toContain('do not send this');
    const list = await w.owner.get(`${w.base}/webhooks`).expect(200);
    expect(JSON.stringify(list.body)).not.toContain(secret);
  });

  it('leaves out projects the creator cannot see, and other projects of a limited webhook', async () => {
    const w = await world();
    const sec = await privateProject(w);
    await subscribe(w, { projectId: w.web.id });
    await makeIssue(w, sec.id);
    await deliverDue(later());
    expect(sent).toHaveLength(0);
  });

  it('retries, then pauses after 20 failures and emails the creator', async () => {
    const w = await world();
    const { webhook } = await subscribe(w);
    answer = 500;
    await makeIssue(w, w.web.id);
    await deliverDue(later());
    const row = await prisma.webhookDelivery.findFirstOrThrow({ where: { subscriptionId: webhook.id } });
    expect(row).toMatchObject({ status: 'pending', attempts: 1 });
    expect(row.nextAttemptAt.getTime()).toBeGreaterThan(Date.now() + 30_000);

    await prisma.webhookSubscription.update({ where: { id: webhook.id }, data: { consecutiveFailures: 19 } });
    await deliverDue(new Date(Date.now() + 2 * 60_000));
    const sub = await prisma.webhookSubscription.findUniqueOrThrow({ where: { id: webhook.id } });
    expect(sub.status).toBe('paused');
    expect(lastEmailTo('owner@example.com')?.subject).toContain('paused');
  });

  it('sends nothing while the workspace is suspended', async () => {
    const w = await world();
    await subscribe(w);
    await makeIssue(w, w.web.id);
    await prisma.organization.update({ where: { id: w.org.id }, data: { suspendedAt: new Date() } });
    await deliverDue(later());
    expect(sent).toHaveLength(0);
    await prisma.organization.update({ where: { id: w.org.id }, data: { suspendedAt: null } });
    await deliverDue(later());
    expect(sent).toHaveLength(1);
  });
});
