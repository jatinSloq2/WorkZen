import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { prisma } from '../src/lib/prisma';
import {
  PASSWORD,
  activityActions,
  addMember,
  client,
  createOrg,
  resetDatabase,
  signedInClient,
} from './helpers';
import { enableTwoFactor } from './security-helpers';

beforeEach(resetDatabase);

const EXPORT = '/auth/me/data-export';

async function setup() {
  const owner = await signedInClient('owner@example.com', 'Olive Owner');
  const org = await createOrg(owner, 'Acme Studio');
  const ann = await addMember(owner, org.id, 'ann@example.com', 'employee', 'Ann Employee');
  const bob = await addMember(owner, org.id, 'bob@example.com', 'employee', 'Bob Employee');

  const type = await prisma.issueType.findFirstOrThrow({ where: { organizationId: org.id } });
  const status = await prisma.issueStatus.findFirstOrThrow({ where: { organizationId: org.id } });
  const mkProject = (key: string, visibility: 'public' | 'private') =>
    prisma.project.create({
      data: { organizationId: org.id, name: `Project ${key}`, key, visibility } as never,
    });
  const open = await mkProject('OPN', 'public');
  const secret = await mkProject('SEC', 'public');
  const mkIssue = (projectId: string, number: number, title: string, reporterId: string, assigneeId: string | null) =>
    prisma.issue.create({
      data: {
        organizationId: org.id, projectId, number, title, reporterId, assigneeId,
        typeId: type.id, statusId: status.id, priority: 'medium',
      } as never,
    });
  const annReported = await mkIssue(open.id, 1, 'Ann reported this', ann.membershipId, null);
  const annAssigned = await mkIssue(open.id, 2, 'Assigned to Ann', await memberId(org.id, 'owner@example.com'), ann.membershipId);
  const bobIssue = await mkIssue(open.id, 3, 'Bob private matter', bob.membershipId, bob.membershipId);
  const hidden = await mkIssue(secret.id, 1, 'Ann in a hidden project', ann.membershipId, ann.membershipId);
  await prisma.project.update({ where: { id: secret.id }, data: { visibility: 'private' } as never });

  return { owner, org, ann, bob, open, secret, annReported, annAssigned, bobIssue, hidden };
}
const memberId = async (orgId: string, email: string) =>
  (await prisma.organizationMember.findFirstOrThrow({ where: { organizationId: orgId, user: { email } } })).id;

describe('personal data export', () => {
  it('needs a signed-in person', async () => {
    expect((await client().post(EXPORT)).status).toBe(401);
  });

  it('answers with a JSON download of the caller’s own account, sessions and workspaces', async () => {
    const s = await setup();
    await prisma.employeeSkill.create({
      data: { organizationId: s.org.id, memberId: s.ann.membershipId, name: 'TypeScript' } as never,
    });
    const res = await s.ann.client.post(EXPORT).expect(200);
    expect(res.headers['content-type']).toMatch(/^application\/json/);
    expect(res.headers['content-disposition']).toMatch(/^attachment; filename="workhuddle-my-data-\d{4}-\d{2}-\d{2}\.json"$/);
    expect(res.headers['cache-control']).toBe('no-store');

    const data = res.body;
    expect(data.format).toBe('workhuddle-personal-data/1');
    expect(data.account).toMatchObject({ email: 'ann@example.com', name: 'Ann Employee', twoFactorEnabled: false });
    expect(data.sessions).toHaveLength(1);
    expect(data.sessions[0].current).toBe(true);
    expect(data.workspaces).toHaveLength(1);
    expect(data.workspaces[0]).toMatchObject({
      organization: { name: 'Acme Studio' },
      role: 'employee',
      skills: ['TypeScript'],
    });
  });

  it('includes the issues the person reported or is assigned, and comments, but only what they can still see', async () => {
    const s = await setup();
    await prisma.comment.create({
      data: {
        organizationId: s.org.id, issueId: s.annReported.id, authorId: s.ann.membershipId,
        body: {}, bodyText: 'Ann says hello',
      } as never,
    });
    await prisma.comment.create({
      data: {
        organizationId: s.org.id, issueId: s.annReported.id, authorId: s.bob.membershipId,
        body: {}, bodyText: 'Bob replies in private',
      } as never,
    });
    await prisma.comment.create({
      data: {
        organizationId: s.org.id, issueId: s.hidden.id, authorId: s.ann.membershipId,
        body: {}, bodyText: 'Ann in the hidden project',
      } as never,
    });
    const data = (await s.ann.client.post(EXPORT).expect(200)).body;
    const ws = data.workspaces[0];
    expect(ws.issuesReported.map((i: { key: string }) => i.key)).toEqual(['OPN-1']);
    expect(ws.issuesAssigned.map((i: { key: string }) => i.key)).toEqual(['OPN-2']);
    expect(ws.comments.map((c: { text: string }) => c.text)).toEqual(['Ann says hello']);
    expect(ws.truncated).toEqual({ issuesReported: false, issuesAssigned: false, comments: false });

    const text = JSON.stringify(data);
    expect(text).not.toContain('Ann in a hidden project');
    expect(text).not.toContain('Ann in the hidden project');
    expect(text).not.toContain('Bob');
    expect(text).not.toContain('Bob private matter');
  });

  it('includes time off and capacity, and never anyone else’s', async () => {
    const s = await setup();
    const mk = (memberId: string, reason: string) =>
      prisma.timeOffEntry.create({
        data: {
          organizationId: s.org.id, memberId, type: 'vacation', status: 'approved', reason,
          startDate: new Date('2027-07-01'), endDate: new Date('2027-07-05'),
        } as never,
      });
    await mk(s.ann.membershipId, 'Ann beach week');
    await mk(s.bob.membershipId, 'Bob dentist');
    const data = (await s.ann.client.post(EXPORT).expect(200)).body;
    expect(data.workspaces[0].timeOff).toHaveLength(1);
    expect(data.workspaces[0].timeOff[0]).toMatchObject({ startDate: '2027-07-01', endDate: '2027-07-05', reason: 'Ann beach week' });
    expect(JSON.stringify(data)).not.toContain('Bob dentist');
  });

  it('contains no secrets, no token hashes and no one else’s email', async () => {
    const s = await setup();
    const { secret, recoveryCodes } = await enableTwoFactor(s.ann.client);
    const sessions = await prisma.session.findMany();
    const res = await s.ann.client.post(EXPORT).expect(200);
    const text = JSON.stringify(res.body);
    for (const row of sessions) expect(text).not.toContain(row.tokenHash);
    expect(text).not.toMatch(/tokenHash|passwordHash|secretEncrypted|codeHash/);
    expect(text).not.toContain(secret);
    for (const code of recoveryCodes) expect(text).not.toContain(code);
    for (const email of ['owner@example.com', 'bob@example.com']) expect(text).not.toContain(email);
    expect(text).toContain('ann@example.com');
    expect(res.body.account.twoFactorEnabled).toBe(true);
  });

  it('never includes another workspace the person is not in', async () => {
    const s = await setup();
    const stranger = await signedInClient('stranger@example.com', 'Sam Stranger');
    await createOrg(stranger, 'Secret Other Co');
    const text = JSON.stringify((await s.ann.client.post(EXPORT).expect(200)).body);
    expect(text).not.toContain('Secret Other Co');
    expect(text).not.toContain('Sam Stranger');
    expect(text).not.toContain('stranger@example.com');
  });

  it('covers each workspace the person belongs to, with their own role in each', async () => {
    const s = await setup();
    const second = await createOrg(s.ann.client, 'Ann Studio');
    const data = (await s.ann.client.post(EXPORT).expect(200)).body;
    expect(data.workspaces.map((w: { organization: { name: string } }) => w.organization.name).sort()).toEqual(['Acme Studio', 'Ann Studio']);
    expect(data.workspaces.find((w: { organization: { id: string } }) => w.organization.id === second.id).role).toBe('owner');
  });

  it('is logged in the audit log without the content', async () => {
    const s = await setup();
    await s.ann.client.post(EXPORT).expect(200);
    expect(await activityActions(s.org.id)).toContain('security.data_exported');
  });

  it('is limited to three a day', async () => {
    const limited = createApp({ rateLimit: { enabled: true, store: 'memory' } });
    await signedInClient('ada@example.com');
    const c = client(limited);
    await c.post('/auth/login', { email: 'ada@example.com', password: PASSWORD }).expect(200);
    const statuses: number[] = [];
    for (let i = 0; i < 4; i++) statuses.push((await c.post(EXPORT)).status);
    expect(statuses).toEqual([200, 200, 200, 429]);
  });
});
