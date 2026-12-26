import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { privateProject, world, type World } from './accountability-helpers';
import { app, resetDatabase } from './helpers';

beforeEach(resetDatabase);

const ALL = ['issues:read', 'issues:write', 'projects:read', 'members:read', 'comments:write'];
const keysUrl = (w: World) => `${w.base}/api-keys`;

async function enable(w: World, personalKeys = false) {
  await w.owner.put(`${keysUrl(w)}/settings`, { enabled: true, personalKeys }).expect(200);
}

async function makeKey(w: World, extra: object = {}, who = w.owner) {
  const res = await who.post(keysUrl(w), { name: 'Script', scopes: ALL, ...extra }).expect(201);
  return res.body.data as { key: string; apiKey: { id: string } };
}

const api = (key: string) => {
  const auth = { Authorization: `Bearer ${key}` };
  return {
    get: (path: string) => request(app).get(`/api/public/v1${path}`).set(auth),
    post: (path: string, body: object) => request(app).post(`/api/public/v1${path}`).set(auth).send(body),
    patch: (path: string, body: object) => request(app).patch(`/api/public/v1${path}`).set(auth).send(body),
  };
};

describe('public API', () => {
  it('creates, moves, comments on and reads an issue, and audits it as done through the API', async () => {
    const w = await world();
    await enable(w);
    const { key } = await makeKey(w);
    const c = api(key);

    const made = await c.post('/issues', { projectId: w.web.id, title: 'From a script' }).expect(201);
    const { id, key: issueRef } = made.body.data.issue;
    const statuses = (await c.get('/meta').expect(200)).body.data.statuses as { id: string; category: string }[];
    const todo = statuses.find((s) => s.category === 'todo')!;
    await c.post(`/issues/${issueRef}/transition`, { statusId: todo.id }).expect(200);
    await c.patch(`/issues/${issueRef}`, { title: 'Renamed' }).expect(200);
    await c.post(`/issues/${issueRef}/comments`, { text: 'Done by a script' }).expect(201);
    const read = await c.get(`/issues/${issueRef}`).expect(200);
    expect(read.body.data.issue).toMatchObject({ id, title: 'Renamed', status: { category: 'todo' } });

    const entries = await prisma.activityLog.findMany({ where: { organizationId: w.org.id, resourceId: id } });
    expect(entries.length).toBeGreaterThan(1);
    expect(JSON.stringify(entries.map((e) => e.metadata))).toContain('wh_live_');
    const list = await w.owner.get(keysUrl(w)).expect(200);
    expect(JSON.stringify(list.body)).not.toContain(key);
    expect(JSON.stringify(list.body)).not.toContain('keyHash');
  });

  it('pages with a cursor and caps the page size', async () => {
    const w = await world();
    await enable(w);
    const c = api((await makeKey(w)).key);
    for (const title of ['a', 'b', 'c']) await c.post('/issues', { projectId: w.web.id, title }).expect(201);
    const first = (await c.get('/issues?limit=2').expect(200)).body.data;
    const second = (await c.get(`/issues?limit=2&cursor=${first.nextCursor}`).expect(200)).body.data;
    expect([...first.items, ...second.items].map((i: { title: string }) => i.title)).toEqual(['a', 'b', 'c']);
    expect(second.nextCursor).toBeNull();
    await c.get('/issues?limit=101').expect(422);
    await c.get('/issues?cursor=nonsense').expect(422);
  });

  it('keeps a key inside its workspace, its project and its scopes', async () => {
    const w = await world();
    await enable(w);
    const sec = await privateProject(w);
    const hidden = await w.owner.post(`${w.base}/issues`, { projectId: sec.id, title: 'Secret' }).expect(201);
    const secretId = hidden.body.data.issue.id;

    const limited = api((await makeKey(w, { projectId: w.web.id })).key);
    await limited.get(`/issues/${secretId}`).expect(404);
    await limited.get(`/projects/${sec.id}`).expect(404);
    await limited.post('/issues', { projectId: sec.id, title: 'x' }).expect(404);
    expect((await limited.get('/issues').expect(200)).body.data.items).toHaveLength(0);

    await w.other.put(`/organizations/${w.otherOrg.id}/api-keys/settings`, { enabled: true, personalKeys: false }).expect(200);
    const foreign = await w.other
      .post(`/organizations/${w.otherOrg.id}/api-keys`, { name: 'B', scopes: ALL })
      .expect(201);
    await api(foreign.body.data.key).get(`/issues/${secretId}`).expect(404);
    await api(foreign.body.data.key).get(`/projects/${w.web.id}`).expect(404);

    const readOnly = api((await makeKey(w, { scopes: ['issues:read'] })).key);
    await readOnly.post('/issues', { projectId: w.web.id, title: 'x' }).expect(403);
  });

  it('gives members read-only personal keys that see only what they see', async () => {
    const w = await world();
    await enable(w);
    await w.dan.client.post(keysUrl(w), { name: 'Mine', scopes: ['issues:read'] }).expect(403);
    await enable(w, true);
    await w.dan.client.post(keysUrl(w), { name: 'Mine', scopes: ['issues:write'] }).expect(403);
    const sec = await privateProject(w);
    const { key } = await makeKey(w, { scopes: ['projects:read'] }, w.dan.client);
    await api(key).get(`/projects/${sec.id}`).expect(404);
  });

  it('refuses revoked, expired, removed and query-string keys', async () => {
    const w = await world();
    await enable(w);
    await api('wh_live_nope').get('/issues').expect(401);

    const revoked = await makeKey(w);
    await w.owner.delete(`${keysUrl(w)}/${revoked.apiKey.id}`).expect(200);
    await api(revoked.key).get('/issues').expect(401);

    const expired = await makeKey(w);
    await prisma.apiKey.update({ where: { id: expired.apiKey.id }, data: { expiresAt: new Date(0) } });
    await api(expired.key).get('/issues').expect(401);

    const admins = await makeKey(w, {}, w.admin.client);
    await api(admins.key).get('/issues').expect(200);
    await w.owner.delete(`${w.base}/members/${w.admin.membershipId}`).expect(200);
    await api(admins.key).get('/issues').expect(401);

    const { key } = await makeKey(w);
    await request(app).get(`/api/public/v1/issues?api_key=${key}`).expect(400);
    await w.owner.put(`${keysUrl(w)}/settings`, { enabled: false, personalKeys: false }).expect(200);
    await api(key).get('/issues').expect(403);
  });
});
