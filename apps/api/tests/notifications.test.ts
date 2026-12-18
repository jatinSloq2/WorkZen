import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { app, ORIGIN, PASSWORD, addMember, client, createOrg, openRules, resetDatabase, signedInClient } from './helpers';
import { prisma } from '../src/lib/prisma';
import { handleOutboxEvent } from '../src/jobs/outbox';
import { env } from '../src/config/env';
import { authenticateSocket } from '../src/realtime/socket-auth';
import { createDueDigests } from '../src/modules/notifications/notifications.digest';
import { deliverDigestEmail, deliverNotificationEmail, type Mail } from '../src/modules/notifications/notifications.email';
import { deliverPush, roomOf } from '../src/modules/notifications/notifications.realtime';
import { sendDeadlineReminders } from '../src/modules/notifications/notifications.reminders';
import { notificationEmailJobs, notificationPushes, outboxJobs } from './fake-queues';

beforeEach(resetDatabase);

async function setup() {
  const owner = await signedInClient('owner@example.com', 'Olive Owner');
  const org = await createOrg(owner, 'Acme Studio', { timezone: 'Asia/Kolkata' });
  const admin = await addMember(owner, org.id, 'admin@example.com', 'admin', 'Adam Admin');
  const eli = await addMember(owner, org.id, 'eli@example.com', 'employee', 'Eli Employee');
  const otto = await addMember(owner, org.id, 'otto@example.com', 'employee', 'Otto Other');
  const viewer = await addMember(owner, org.id, 'viewer@example.com', 'viewer', 'Vera Viewer');
  const ownerMember = await prisma.organizationMember.findFirstOrThrow({
    where: { organizationId: org.id, role: 'owner' },
  });
  return { owner, org, admin, eli, otto, viewer, ownerId: ownerMember.id, ownerUserId: ownerMember.userId };
}
type S = Awaited<ReturnType<typeof setup>>;

const base = (s: S) => `/organizations/${s.org.id}`;
const say = (text: string) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });
const sayHi = (memberId: string, label: string) => ({
  type: 'doc',
  content: [
    { type: 'paragraph', content: [{ type: 'text', text: 'Hi ' }, { type: 'mention', attrs: { memberId, label } }] },
  ],
});

async function project(s: S, key = 'WEB', extra: object = {}) {
  const res = await s.owner.post(`${base(s)}/projects`, { key, name: `Project ${key}`, ...extra }).expect(201);
  return res.body.data.project as { id: string };
}
async function issue(s: S, projectId: string, title = 'An issue') {
  const res = await s.owner.post(`${base(s)}/issues`, { projectId, title }).expect(201);
  return res.body.data.issue as { id: string; key: string };
}
const assign = (s: S, issueId: string, memberId: string | null) =>
  s.owner.post(`${base(s)}/issues/${issueId}/assign`, { assigneeId: memberId }).expect(200);
const comment = (s: S, who: { post: S['owner']['post'] }, issueId: string, body: object) =>
  who.post(`${base(s)}/issues/${issueId}/comments`, { body }).expect(201);

/** Runs the worker side for every event the API handed to the queue. */
async function drain() {
  const ids = outboxJobs.splice(0);
  for (const id of ids) await handleOutboxEvent(id);
}
const writeEvent = async (s: S, type: string, payload: object) => {
  const row = await prisma.outboxEvent.create({
    data: { organizationId: s.org.id, type, payload: { organizationId: s.org.id, ...payload } },
  });
  await handleOutboxEvent(row.id);
};
const inbox = async (s: S, who: { get: S['owner']['get'] }, rest = '') =>
  (await who.get(`${base(s)}/notifications${rest}`).expect(200)).body.data as {
    items: { id: string; kind: string; summary: string; issue: { key: string; title: string } | null; actor: { name: string } | null }[];
    total: number;
    unread: number;
  };
const kindsOf = async (s: S, who: { get: S['owner']['get'] }) => (await inbox(s, who)).items.map((i) => i.kind).sort();
const countRows = (memberId: string) => prisma.notification.count({ where: { memberId } });
const setPrefs = (s: S, who: { put: S['owner']['put'] }, body: object) =>
  who.put(`${base(s)}/notifications/preferences`, body).expect(200);

async function withAssigned() {
  const s = await setup();
  const p = await project(s);
  const i = await issue(s, p.id);
  await assign(s, i.id, s.eli.membershipId);
  await drain();
  return { s, p, i };
}

describe('who gets what', () => {
  it('tells the assignee about an assignment, and never the person who did it', async () => {
    const { s } = await withAssigned();
    const mine = await inbox(s, s.eli.client);
    expect(mine.items).toHaveLength(1);
    expect(mine.items[0]).toMatchObject({ kind: 'assignment', actor: { name: 'Olive Owner' } });
    expect(mine.items[0]!.summary).toContain('assigned this to you');
    expect((await inbox(s, s.owner)).items).toHaveLength(0);
  });

  it('sends a comment to the assignee and reporter, not to the commenter', async () => {
    const { s, i } = await withAssigned();
    await comment(s, s.otto.client, i.id, say('Looks good'));
    await drain();
    expect(await kindsOf(s, s.eli.client)).toEqual(['assignment', 'comment']);
    expect(await kindsOf(s, s.owner)).toEqual(['comment']); // the reporter
    expect(await kindsOf(s, s.otto.client)).toEqual([]);
  });

  it('sends a mention as a mention, not also as a comment, and still tells the others', async () => {
    const { s, i } = await withAssigned();
    await comment(s, s.otto.client, i.id, sayHi(s.eli.membershipId, 'Eli Employee'));
    await drain();
    expect(await kindsOf(s, s.eli.client)).toEqual(['assignment', 'mention']);
    expect(await kindsOf(s, s.owner)).toEqual(['comment']);
  });

  it('mentions only people newly named by an edit', async () => {
    const { s, i } = await withAssigned();
    const made = await comment(s, s.otto.client, i.id, sayHi(s.eli.membershipId, 'Eli Employee'));
    await drain();
    const id = made.body.data.comment.id as string;
    await s.otto.client
      .patch(`${base(s)}/issues/${i.id}/comments/${id}`, { body: sayHi(s.eli.membershipId, 'Eli Employee') })
      .expect(200);
    await drain();
    expect((await kindsOf(s, s.eli.client)).filter((k) => k === 'mention')).toHaveLength(1);
  });

  it('tells followers about a status change, and only followers and people on the issue', async () => {
    const { s, i } = await withAssigned();
    await s.otto.client.put(`${base(s)}/issues/${i.id}/subscription`).expect(200);
    await openRules(s.org.id);
    const meta = (await s.owner.get(`${base(s)}/issues/meta`).expect(200)).body.data as {
      statuses: { id: string; category: string }[];
    };
    const target = meta.statuses.find((x) => x.category === 'in_progress')!;
    await s.owner.post(`${base(s)}/issues/${i.id}/transition`, { statusId: target.id }).expect(200);
    await drain();
    expect(await kindsOf(s, s.eli.client)).toEqual(['assignment', 'status_change']);
    expect(await kindsOf(s, s.otto.client)).toEqual(['status_change']);
    expect(await kindsOf(s, s.owner)).toEqual([]); // the actor
    expect(await kindsOf(s, s.viewer.client)).toEqual([]); // follows nothing
  });

  it('creates the Phase 9 contract events: review, blocker, timer', async () => {
    const { s, i } = await withAssigned();
    const issueId = i.id;
    await writeEvent(s, 'review.requested', { issueId, actorId: s.ownerId, reviewerIds: [s.otto.membershipId, s.ownerId] });
    expect(await kindsOf(s, s.otto.client)).toEqual(['review']);
    expect(await kindsOf(s, s.owner)).toEqual([]); // asked themselves: they are the actor

    await writeEvent(s, 'review.approved', { issueId, actorId: s.otto.membershipId, reviewId: 'r1' });
    await writeEvent(s, 'review.changes_requested', { issueId, actorId: s.otto.membershipId, reviewId: 'r2' });
    await writeEvent(s, 'blocker.raised', { issueId, actorId: s.otto.membershipId, blockerId: 'b1' });
    await writeEvent(s, 'blocker.resolved', { issueId, actorId: s.otto.membershipId, blockerId: 'b1' });
    await writeEvent(s, 'timer.autostopped', { issueId, actorId: s.eli.membershipId, memberId: s.eli.membershipId, workLogId: 'w1' });

    const eli = (await inbox(s, s.eli.client)).items;
    expect(eli.map((n) => n.kind).sort()).toEqual(['assignment', 'blocker', 'blocker', 'review', 'review', 'timer_autostopped']);
    expect(eli.find((n) => n.kind === 'timer_autostopped')!.summary).toBe('Your timer was stopped automatically');
    // The one who did it hears nothing back.
    expect((await kindsOf(s, s.otto.client)).filter((k) => k !== 'review')).toEqual([]);
    expect(await kindsOf(s, s.owner)).toEqual(['blocker', 'blocker', 'review', 'review']);
  });

  it('ignores a contract event it cannot read instead of retrying it forever', async () => {
    const { s } = await withAssigned();
    const row = await prisma.outboxEvent.create({
      data: { organizationId: s.org.id, type: 'review.requested', payload: { nope: true } },
    });
    await handleOutboxEvent(row.id);
    expect((await prisma.outboxEvent.findUniqueOrThrow({ where: { id: row.id } })).processedAt).not.toBeNull();
  });

  it('tells approvers about time off, and the person about the decision', async () => {
    const s = await setup();
    const res = await s.eli.client
      .post(`${base(s)}/time-off`, { startDate: '2027-03-01', endDate: '2027-03-05', type: 'vacation' })
      .expect(201);
    await drain();
    expect(await kindsOf(s, s.owner)).toEqual(['time_off_requested']);
    expect(await kindsOf(s, s.admin.client)).toEqual(['time_off_requested']);
    expect(await kindsOf(s, s.eli.client)).toEqual([]);
    expect(await kindsOf(s, s.otto.client)).toEqual([]);
    const ask = (await inbox(s, s.admin.client)).items[0]!;
    expect(ask.summary).toBe('Eli Employee asked for time off (2027-03-01 to 2027-03-05)');

    await s.admin.client.post(`${base(s)}/time-off/${res.body.data.entry.id}/decision`, { decision: 'approved' }).expect(200);
    await drain();
    expect((await inbox(s, s.eli.client)).items.map((n) => n.kind)).toEqual(['time_off_decided']);
    expect((await inbox(s, s.admin.client)).items.map((n) => n.kind)).toEqual(['time_off_requested']); // not the decider
  });

  it('stops showing a time off request to someone who no longer decides it', async () => {
    const s = await setup();
    const lead = await addMember(s.owner, s.org.id, 'lead@example.com', 'team_lead', 'Lena Lead');
    const team = (await s.owner.post(`${base(s)}/teams`, { name: 'Alpha', leadMemberIds: [lead.membershipId] }).expect(201)).body.data.team;
    await s.owner.post(`${base(s)}/teams/${team.id}/members`, { memberId: s.eli.membershipId }).expect(201);
    await s.eli.client.post(`${base(s)}/time-off`, { startDate: '2027-03-01', endDate: '2027-03-02', type: 'vacation' }).expect(201);
    await drain();
    expect(await kindsOf(s, lead.client)).toEqual(['time_off_requested']);
    await s.owner.delete(`${base(s)}/teams/${team.id}/members/${s.eli.membershipId}`).expect(200);
    expect(await kindsOf(s, lead.client)).toEqual([]);
    expect((await inbox(s, lead.client)).unread).toBe(0);
  });

  it('is safe to handle the same event twice', async () => {
    const { s, i } = await withAssigned();
    await comment(s, s.otto.client, i.id, say('Once'));
    const ids = [...outboxJobs];
    await drain();
    // The queue delivers the events again (the worker died before it could mark them done).
    await prisma.outboxEvent.updateMany({ data: { processedAt: null } });
    for (const id of ids) await handleOutboxEvent(id);
    expect((await inbox(s, s.eli.client)).items.filter((n) => n.kind === 'comment')).toHaveLength(1);
  });

  it('ignores the organization in a payload: the outbox row decides', async () => {
    const { s, i } = await withAssigned();
    const other = await signedInClient('x@example.com', 'Xena');
    const foreign = await createOrg(other, 'Elsewhere');
    const row = await prisma.outboxEvent.create({
      data: {
        organizationId: foreign.id,
        type: 'blocker.raised',
        payload: { organizationId: s.org.id, issueId: i.id, actorId: s.ownerId },
      },
    });
    await handleOutboxEvent(row.id);
    expect(await prisma.notification.count({ where: { organizationId: s.org.id, kind: 'blocker' } })).toBe(0);
  });
});

describe('deadline reminders', () => {
  const MORNING = new Date('2026-12-17T10:00:00Z'); // 15:30 in Kolkata
  const EARLY = new Date('2026-12-17T01:00:00Z'); // 06:30 in Kolkata

  async function due() {
    const { s, p, i } = await withAssigned();
    const dueToday = await issue(s, p.id, 'Due today');
    const notAssigned = await issue(s, p.id, 'Nobody has it');
    const finished = await issue(s, p.id, 'Already done');
    await assign(s, dueToday.id, s.eli.membershipId);
    await assign(s, finished.id, s.eli.membershipId);
    const done = await prisma.issueStatus.findFirstOrThrow({ where: { organizationId: s.org.id, category: 'done' } });
    const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
    await prisma.issue.update({ where: { id: i.id }, data: { dueDate: day('2026-12-10') } });
    await prisma.issue.update({ where: { id: dueToday.id }, data: { dueDate: day('2026-12-17') } });
    await prisma.issue.update({ where: { id: notAssigned.id }, data: { dueDate: day('2026-12-10') } });
    await prisma.issue.update({ where: { id: finished.id }, data: { dueDate: day('2026-12-10'), statusId: done.id } });
    return { s, i, dueToday, notAssigned };
  }
  const reminders = (s: S) => prisma.notification.findMany({ where: { organizationId: s.org.id, kind: 'deadline_reminder' } });

  it('reminds the assignee of due and overdue open issues, once per day', async () => {
    const { s, i, dueToday } = await due();
    await sendDeadlineReminders(MORNING);
    await sendDeadlineReminders(MORNING);
    await sendDeadlineReminders(new Date('2026-12-17T12:00:00Z'));
    const rows = await reminders(s);
    expect(rows).toHaveLength(2);
    expect(rows.every((r) => r.memberId === s.eli.membershipId)).toBe(true);
    expect(rows.map((r) => r.issueId).sort()).toEqual([i.id, dueToday.id].sort());
    const texts = (await inbox(s, s.eli.client)).items.map((n) => n.summary);
    expect(texts).toContain('Due today');
    expect(texts).toContain('Overdue since 2026-12-10');
    // The next day is a new day.
    await sendDeadlineReminders(new Date('2026-12-18T10:00:00Z'));
    expect((await reminders(s)).length).toBeGreaterThan(2);
  });

  it('waits for the organization morning, and changes nothing on the issue', async () => {
    const { s, i } = await due();
    const before = await prisma.issue.findUniqueOrThrow({ where: { id: i.id } });
    await sendDeadlineReminders(EARLY);
    expect(await reminders(s)).toHaveLength(0);
    await sendDeadlineReminders(MORNING);
    const after = await prisma.issue.findUniqueOrThrow({ where: { id: i.id } });
    expect(after.statusId).toBe(before.statusId);
    expect(after.dueDate).toEqual(before.dueDate);
  });

  it('does not remind someone who cannot open the project', async () => {
    const { s } = await due();
    await prisma.project.updateMany({ where: { organizationId: s.org.id }, data: { visibility: 'private' } });
    await sendDeadlineReminders(MORNING);
    expect(await reminders(s)).toHaveLength(0);
  });
});

describe('private projects', () => {
  async function privateSetup() {
    const s = await setup();
    const secret = await project(s, 'SEC', { visibility: 'private' });
    const url = `${base(s)}/projects/${secret.id}/members`;
    await s.owner.post(url, { memberId: s.eli.membershipId }).expect(201);
    await s.owner.post(url, { memberId: s.otto.membershipId }).expect(201);
    const i = await issue(s, secret.id, 'Layoff plan');
    await assign(s, i.id, s.eli.membershipId);
    await comment(s, s.otto.client, i.id, say('Draft attached'));
    await drain();
    return { s, secret, i, url };
  }

  it('stops delivering, and stops showing old rows, when someone loses the project', async () => {
    const { s, i, url } = await privateSetup();
    const before = await inbox(s, s.eli.client);
    expect(before.items.map((n) => n.kind).sort()).toEqual(['assignment', 'comment']);
    expect(before.unread).toBe(2);
    const oldId = before.items[0]!.id;

    await s.owner.delete(`${url}/${s.eli.membershipId}`).expect(200);

    // Old rows are in the database but cannot be read, listed, counted or marked.
    const after = await inbox(s, s.eli.client);
    expect(after).toMatchObject({ items: [], total: 0, unread: 0 });
    expect(JSON.stringify(after)).not.toContain('Layoff');
    const count = await s.eli.client.get(`${base(s)}/notifications/unread-count`).expect(200);
    expect(count.body.data.unread).toBe(0);
    expect((await s.eli.client.post(`${base(s)}/notifications/${oldId}/read`)).status).toBe(404);
    expect(await countRows(s.eli.membershipId)).toBe(2);

    // New events make nothing for them.
    await comment(s, s.otto.client, i.id, say('Second thought'));
    await drain();
    expect(await countRows(s.eli.membershipId)).toBe(2);
    expect((await kindsOf(s, s.owner))).toEqual(['comment', 'comment']);
  });

  it('does not create anything for someone who never had access', async () => {
    const { s, i } = await privateSetup();
    // A follower row written by hand (an old row, a bug elsewhere) still gets nothing.
    await prisma.issueSubscription.create({
      data: { organizationId: s.org.id, issueId: i.id, memberId: s.viewer.membershipId, reason: 'manual' },
    });
    await comment(s, s.otto.client, i.id, say('Hello'));
    await drain();
    expect(await countRows(s.viewer.membershipId)).toBe(0);
    // An explicit review request does not open the door either.
    await writeEvent(s, 'review.requested', { issueId: i.id, actorId: s.ownerId, reviewerIds: [s.viewer.membershipId] });
    expect(await countRows(s.viewer.membershipId)).toBe(0);
  });

  it('sends no email to someone who lost access after the notification was made', async () => {
    const { s, i, url } = await privateSetup();
    await comment(s, s.otto.client, i.id, sayHi(s.eli.membershipId, 'Eli Employee'));
    await drain();
    const delivery = await prisma.notificationDelivery.findFirstOrThrow({
      where: { notification: { memberId: s.eli.membershipId, kind: 'mention' } },
    });
    await s.owner.delete(`${url}/${s.eli.membershipId}`).expect(200);
    const send = vi.fn(async (_m: Mail) => undefined);
    const outcome = await deliverNotificationEmail(delivery.id, { number: 1, max: 5 }, send);
    expect(outcome.status).toBe('skipped');
    expect(send).not.toHaveBeenCalled();
    expect((await prisma.notificationDelivery.findUniqueOrThrow({ where: { id: delivery.id } })).status).toBe('skipped');
  });

  it('puts no title and no count in a push for someone who lost access', async () => {
    const { s, url } = await privateSetup();
    const note = await prisma.notification.findFirstOrThrow({ where: { memberId: s.eli.membershipId, kind: 'comment' } });
    await s.owner.delete(`${url}/${s.eli.membershipId}`).expect(200);
    const emitted: { room: string; event: string; payload: unknown }[] = [];
    const io = { to: (room: string) => ({ emit: (event: string, payload: unknown) => void emitted.push({ room, event, payload }) }) };
    await deliverPush(io, {
      organizationId: s.org.id,
      memberId: s.eli.membershipId,
      userId: s.eli.userId,
      notificationId: note.id,
    });
    expect(emitted.map((e) => e.event)).toEqual(['notification:unread']);
    expect(emitted[0]!.payload).toEqual({ organizationId: s.org.id, unread: 0 });
    expect(JSON.stringify(emitted)).not.toContain('Layoff');
    expect(emitted.every((e) => e.room === roomOf(s.eli.userId))).toBe(true);
  });
});

describe('inbox', () => {
  it('lists newest first, pages, counts unread, and marks one or all read', async () => {
    const { s, i } = await withAssigned();
    for (const n of [1, 2, 3]) {
      await comment(s, s.otto.client, i.id, say(`Comment ${n}`));
      await drain();
    }
    const all = await inbox(s, s.eli.client);
    expect(all).toMatchObject({ total: 4, unread: 4 });
    const page = await inbox(s, s.eli.client, '?pageSize=2&page=2');
    expect(page.items).toHaveLength(2);
    expect(page.total).toBe(4);
    expect(page.items.at(-1)!.kind).toBe('assignment'); // the oldest

    const one = await s.eli.client.post(`${base(s)}/notifications/${all.items[0]!.id}/read`).expect(200);
    expect(one.body.data.unread).toBe(3);
    await s.eli.client.post(`${base(s)}/notifications/${all.items[0]!.id}/read`).expect(200); // again: no change
    expect((await inbox(s, s.eli.client, '?filter=unread')).items).toHaveLength(3);
    const every = await s.eli.client.post(`${base(s)}/notifications/read-all`).expect(200);
    expect(every.body.data.unread).toBe(0);
    expect((await inbox(s, s.eli.client, '?filter=unread')).items).toHaveLength(0);
    expect((await inbox(s, s.eli.client)).total).toBe(4);
    // Nobody else's inbox was touched.
    expect((await inbox(s, s.owner)).unread).toBe(3);
  });

  it('gives the issue key and title for the link, and refuses another person\'s row', async () => {
    const { s, i } = await withAssigned();
    const mine = (await inbox(s, s.eli.client)).items[0]!;
    expect(mine.issue).toMatchObject({ key: i.key, title: 'An issue' });
    expect((await s.otto.client.post(`${base(s)}/notifications/${mine.id}/read`)).status).toBe(404);
    expect((await s.eli.client.post(`${base(s)}/notifications/not-a-uuid/read`)).status).toBe(404);
  });
});

describe('another organization', () => {
  it('cannot read or change any of it', async () => {
    const { s } = await withAssigned();
    const mine = (await inbox(s, s.eli.client)).items[0]!;
    const stranger = await signedInClient('stranger@example.com', 'Sam Stranger');
    await createOrg(stranger, 'Elsewhere');
    const o = base(s);
    const attempts = [
      await stranger.get(`${o}/notifications`),
      await stranger.get(`${o}/notifications/unread-count`),
      await stranger.post(`${o}/notifications/read-all`),
      await stranger.post(`${o}/notifications/${mine.id}/read`),
      await stranger.get(`${o}/notifications/preferences`),
      await stranger.put(`${o}/notifications/preferences`, { digest: 'daily' }),
    ];
    for (const res of attempts) expect([403, 404]).toContain(res.status);
    expect((await inbox(s, s.eli.client)).unread).toBe(1);
    const ownPrefs = await prisma.notificationPreference.count({ where: { organizationId: s.org.id } });
    expect(ownPrefs).toBe(0);
    // And with no session at all.
    expect((await client().get(`${o}/notifications`)).status).toBe(401);
  });

  it('keeps a person\'s notifications per organization', async () => {
    const { s } = await withAssigned();
    const second = await createOrg(s.eli.client, 'Eli Studio');
    const here = (await s.eli.client.get(`/organizations/${second.id}/notifications`).expect(200)).body.data;
    expect(here).toMatchObject({ total: 0, unread: 0 });
    // The first organization's row is not readable through the second one.
    const mine = (await inbox(s, s.eli.client)).items[0]!;
    expect((await s.eli.client.post(`/organizations/${second.id}/notifications/${mine.id}/read`)).status).toBe(404);
  });
});

describe('preferences and channels', () => {
  it('returns the defaults, then saves changes and keeps only what differs', async () => {
    const s = await setup();
    const first = (await s.eli.client.get(`${base(s)}/notifications/preferences`).expect(200)).body.data.preferences;
    expect(first.digest).toBe('off');
    expect(first.quietHours).toMatchObject({ enabled: false, timezone: 'Asia/Kolkata' });
    expect(first.kinds.mention).toEqual({ inApp: true, email: true });
    expect(first.kinds.comment).toEqual({ inApp: true, email: false });

    const saved = (
      await setPrefs(s, s.eli.client, {
        kinds: { mention: { email: false }, comment: { email: true } },
        quietHours: { enabled: true, start: '22:00', end: '07:00', timezone: 'Europe/Berlin' },
        digest: 'daily',
      })
    ).body.data.preferences;
    expect(saved.kinds.mention.email).toBe(false);
    expect(saved.kinds.comment.email).toBe(true);
    expect(saved.quietHours).toEqual({ enabled: true, start: '22:00', end: '07:00', timezone: 'Europe/Berlin' });
    // Setting a value back to its default stores nothing for it.
    await setPrefs(s, s.eli.client, { kinds: { mention: { email: true } } });
    const row = await prisma.notificationPreference.findFirstOrThrow({ where: { memberId: s.eli.membershipId } });
    expect(row.kinds).toEqual({ comment: { email: true } });
    // Someone else's preferences are their own.
    expect((await s.otto.client.get(`${base(s)}/notifications/preferences`)).body.data.preferences.digest).toBe('off');
    await s.eli.client.put(`${base(s)}/notifications/preferences`, { digest: 'hourly' }).expect(422);
  });

  it('makes no row for a kind that is off in both channels', async () => {
    const { s, i } = await withAssigned();
    await setPrefs(s, s.eli.client, { kinds: { comment: { inApp: false, email: false } } });
    await comment(s, s.otto.client, i.id, say('Hi'));
    await drain();
    expect(await kindsOf(s, s.eli.client)).toEqual(['assignment']);
  });

  it('queues an email for the kinds that ask for one, and not for the rest', async () => {
    const { s, i } = await withAssigned();
    expect(notificationEmailJobs).toHaveLength(1); // the assignment
    await comment(s, s.otto.client, i.id, say('No email for this'));
    await drain();
    expect(notificationEmailJobs).toHaveLength(1);
    await setPrefs(s, s.eli.client, { kinds: { comment: { email: true } } });
    await comment(s, s.otto.client, i.id, say('Now there is'));
    await drain();
    expect(notificationEmailJobs).toHaveLength(2);
    expect(notificationEmailJobs.every((j) => j.job.target === 'notification')).toBe(true);
  });

  it('can keep a notification out of the inbox and still email it', async () => {
    const { s, i } = await withAssigned();
    await setPrefs(s, s.eli.client, { kinds: { comment: { inApp: false, email: true } } });
    await comment(s, s.otto.client, i.id, say('Mail only'));
    await drain();
    expect(await kindsOf(s, s.eli.client)).toEqual(['assignment']);
    expect(await prisma.notification.count({ where: { memberId: s.eli.membershipId, kind: 'comment', inApp: false } })).toBe(1);
    expect((await inbox(s, s.eli.client)).unread).toBe(1);
  });

  it('holds an email back until quiet hours end', async () => {
    const s = await setup();
    const now = Date.now();
    const hhmm = (ms: number) => new Date(ms).toISOString().slice(11, 16);
    await setPrefs(s, s.eli.client, {
      quietHours: { enabled: true, start: hhmm(now - 3_600_000), end: hhmm(now + 3_600_000), timezone: 'UTC' },
    });
    const p = await project(s);
    const i = await issue(s, p.id);
    await assign(s, i.id, s.eli.membershipId);
    await drain();
    expect(notificationEmailJobs).toHaveLength(1);
    expect(notificationEmailJobs[0]!.delayMs).toBeGreaterThan(0);
    expect(notificationEmailJobs[0]!.delayMs).toBeLessThanOrEqual(3_600_000 + 60_000);
    // The inbox still fills at once; only the email waits.
    expect(await kindsOf(s, s.eli.client)).toEqual(['assignment']);
    // And the worker defers again if it runs early.
    const delivery = await prisma.notificationDelivery.findFirstOrThrow();
    const send = vi.fn(async (_m: Mail) => undefined);
    const outcome = await deliverNotificationEmail(delivery.id, { number: 1, max: 5 }, send);
    expect(outcome.status).toBe('deferred');
    expect(send).not.toHaveBeenCalled();
  });
});

describe('email delivery', () => {
  async function mention() {
    const { s, i } = await withAssigned();
    await comment(s, s.otto.client, i.id, sayHi(s.eli.membershipId, 'Eli Employee'));
    await drain();
    const delivery = await prisma.notificationDelivery.findFirstOrThrow({
      where: { notification: { memberId: s.eli.membershipId, kind: 'mention' } },
    });
    return { s, i, delivery };
  }
  const status = async (id: string) => prisma.notificationDelivery.findUniqueOrThrow({ where: { id } });

  it('sends a short, plain email with a link and an unsubscribe link', async () => {
    const { s, i, delivery } = await mention();
    const send = vi.fn(async (_m: Mail) => undefined);
    expect((await deliverNotificationEmail(delivery.id, { number: 1, max: 5 }, send)).status).toBe('sent');
    const mail = send.mock.calls[0]![0];
    expect(mail.to).toBe('eli@example.com');
    expect(mail.subject).toBe(`Otto Other mentioned you in a comment (${i.key})`);
    expect(mail.text).toContain(`/w/${s.org.slug}/issues/${i.key}`);
    expect(mail.text).toContain('/unsubscribe?token=');
    expect(mail.headers['List-Unsubscribe']).toContain('/unsubscribe?token=');
    expect(mail.messageId).toContain(delivery.id);
    expect(mail.html).not.toContain('<script');
    expect(await status(delivery.id)).toMatchObject({ status: 'sent', attempts: 1 });
  });

  it('does not send twice after a retry, or a duplicate job', async () => {
    const { delivery } = await mention();
    let calls = 0;
    const flaky = vi.fn(async (_m: Mail) => {
      calls += 1;
      if (calls === 1) throw new Error('SMTP down');
    });
    await expect(deliverNotificationEmail(delivery.id, { number: 1, max: 5 }, flaky)).rejects.toThrow('SMTP down');
    expect(await status(delivery.id)).toMatchObject({ status: 'pending', attempts: 1, lastError: 'SMTP down' });
    expect((await deliverNotificationEmail(delivery.id, { number: 2, max: 5 }, flaky)).status).toBe('sent');
    expect(calls).toBe(2); // one failure, one delivery
    // The queue delivers the same job again: nothing is sent.
    expect((await deliverNotificationEmail(delivery.id, { number: 3, max: 5 }, flaky)).status).toBe('noop');
    expect(calls).toBe(2);
    expect(await status(delivery.id)).toMatchObject({ status: 'sent', attempts: 2 });
  });

  it('does not send twice when two workers pick it up at once', async () => {
    const { delivery } = await mention();
    const send = vi.fn(async (_m: Mail) => new Promise<undefined>((r) => setTimeout(() => r(undefined), 20)));
    const results = await Promise.all([
      deliverNotificationEmail(delivery.id, { number: 1, max: 5 }, send),
      deliverNotificationEmail(delivery.id, { number: 1, max: 5 }, send),
    ]);
    expect(send).toHaveBeenCalledTimes(1);
    expect(results.map((r) => r.status).sort()).toEqual(['noop', 'sent']);
  });

  it('dead-letters after the last attempt, and never sends it again', async () => {
    const { delivery } = await mention();
    const failing = vi.fn(async (_m: Mail) => {
      throw new Error('mailbox full');
    });
    await expect(deliverNotificationEmail(delivery.id, { number: 1, max: 2 }, failing)).rejects.toThrow();
    expect((await status(delivery.id)).status).toBe('pending');
    await expect(deliverNotificationEmail(delivery.id, { number: 2, max: 2 }, failing)).rejects.toThrow();
    expect(await status(delivery.id)).toMatchObject({ status: 'dead', attempts: 2, lastError: 'mailbox full' });
    const ok = vi.fn(async (_m: Mail) => undefined);
    expect((await deliverNotificationEmail(delivery.id, { number: 3, max: 2 }, ok)).status).toBe('noop');
    expect(ok).not.toHaveBeenCalled();
  });

  it('skips an email the person turned off, or already read', async () => {
    const { s, delivery } = await mention();
    await setPrefs(s, s.eli.client, { kinds: { mention: { email: false } } });
    const send = vi.fn(async (_m: Mail) => undefined);
    expect((await deliverNotificationEmail(delivery.id, { number: 1, max: 5 }, send)).status).toBe('skipped');
    expect(send).not.toHaveBeenCalled();
  });

  it('skips an email for something already read', async () => {
    const { s, delivery } = await mention();
    const row = await prisma.notification.findFirstOrThrow({ where: { id: delivery.notificationId } });
    await s.eli.client.post(`${base(s)}/notifications/${row.id}/read`).expect(200);
    const send = vi.fn(async (_m: Mail) => undefined);
    expect((await deliverNotificationEmail(delivery.id, { number: 1, max: 5 }, send)).status).toBe('skipped');
    expect(send).not.toHaveBeenCalled();
  });
});

describe('unsubscribe link', () => {
  async function tokenFromMention() {
    const { s, i } = await withAssigned();
    await comment(s, s.otto.client, i.id, sayHi(s.eli.membershipId, 'Eli Employee'));
    await drain();
    const delivery = await prisma.notificationDelivery.findFirstOrThrow({
      where: { notification: { memberId: s.eli.membershipId, kind: 'mention' } },
    });
    const send = vi.fn(async (_m: Mail) => undefined);
    await deliverNotificationEmail(delivery.id, { number: 1, max: 5 }, send);
    const token = decodeURIComponent(send.mock.calls[0]![0].text.match(/token=([^\s&]+)/)![1]!);
    return { s, token };
  }

  it('turns off that kind of email without a login, once', async () => {
    const { s, token } = await tokenFromMention();
    const stored = await prisma.notificationUnsubscribeToken.findFirstOrThrow();
    expect(stored.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(stored.tokenHash).not.toContain(token);

    const anon = client();
    const first = await anon.post('/notifications/unsubscribe', { token }).expect(200);
    expect(first.body.data.result).toEqual({ target: 'mention', label: 'Mentions' });
    const prefs = (await s.eli.client.get(`${base(s)}/notifications/preferences`).expect(200)).body.data.preferences;
    expect(prefs.kinds.mention.email).toBe(false);
    expect(prefs.kinds.mention.inApp).toBe(true);
    expect(prefs.kinds.assignment.email).toBe(true);

    const again = await anon.post('/notifications/unsubscribe', { token });
    expect(again.status).toBe(400);
    expect(again.body.code).toBe('INVALID_TOKEN');
  });

  it('refuses a guessed, malformed or expired token', async () => {
    const { token } = await tokenFromMention();
    const anon = client();
    expect((await anon.post('/notifications/unsubscribe', { token: 'x'.repeat(43) })).status).toBe(400);
    expect((await anon.post('/notifications/unsubscribe', { token: 'short' })).status).toBe(422);
    expect((await anon.post('/notifications/unsubscribe', {})).status).toBe(422);
    await prisma.notificationUnsubscribeToken.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await anon.post('/notifications/unsubscribe', { token })).status).toBe(400);
  });

  it('turns the digest off from a digest email', async () => {
    const { s, i } = await withAssigned();
    await setPrefs(s, s.eli.client, { digest: 'daily' });
    await comment(s, s.otto.client, i.id, sayHi(s.eli.membershipId, 'Eli Employee'));
    await drain();
    await createDueDigests(new Date('2026-12-17T10:00:00Z'));
    const run = await prisma.notificationDigestRun.findFirstOrThrow();
    const send = vi.fn(async (_m: Mail) => undefined);
    await deliverDigestEmail(run.id, { number: 1, max: 5 }, send, new Date('2026-12-17T10:00:00Z'));
    const token = decodeURIComponent(send.mock.calls[0]![0].text.match(/token=([^\s&]+)/)![1]!);
    const res = await client().post('/notifications/unsubscribe', { token }).expect(200);
    expect(res.body.data.result.target).toBe('digest');
    const prefs = (await s.eli.client.get(`${base(s)}/notifications/preferences`).expect(200)).body.data.preferences;
    expect(prefs.digest).toBe('off');
  });
});

describe('digests', () => {
  const NOW = new Date('2026-12-17T10:00:00Z'); // 15:30 in Kolkata

  async function withDigest(frequency: 'daily' | 'weekly' = 'daily') {
    const { s, i } = await withAssigned(); // eli already has an assignment
    await setPrefs(s, s.eli.client, { digest: frequency });
    notificationEmailJobs.length = 0;
    await comment(s, s.otto.client, i.id, sayHi(s.eli.membershipId, 'Eli Employee'));
    await drain();
    return { s, i };
  }

  it('sends no instant email to someone who chose a digest, and one digest of their unread items', async () => {
    const { s } = await withDigest();
    expect(notificationEmailJobs).toHaveLength(0);
    expect(await prisma.notificationDelivery.count()).toBe(1); // the assignment from before the choice
    const result = await createDueDigests(NOW);
    expect(result.created).toBe(1);
    const run = await prisma.notificationDigestRun.findFirstOrThrow({ where: { memberId: s.eli.membershipId } });
    expect(run).toMatchObject({ frequency: 'daily', periodKey: '2026-12-17', itemCount: 2, status: 'pending' });
    expect(notificationEmailJobs.at(-1)!.job).toEqual({ target: 'digest', id: run.id });

    // Once per period, however often the job runs.
    expect((await createDueDigests(NOW)).created).toBe(0);
    expect((await createDueDigests(new Date('2026-12-17T14:00:00Z'))).created).toBe(0);
    expect(await prisma.notificationDigestRun.count()).toBe(1);

    const send = vi.fn(async (_m: Mail) => undefined);
    expect((await deliverDigestEmail(run.id, { number: 1, max: 5 }, send, NOW)).status).toBe('sent');
    const mail = send.mock.calls[0]![0];
    expect(mail.subject).toContain('2 unread notifications');
    expect(mail.text).toContain('Mentions (1)');
    expect(mail.text).toContain('Assigned to you (1)');
    expect(mail.text.indexOf('Mentions')).toBeLessThan(mail.text.indexOf('Assigned to you'));
    expect((await deliverDigestEmail(run.id, { number: 2, max: 5 }, send, NOW)).status).toBe('noop');
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('is not due before 08:00 local time, and is held during quiet hours', async () => {
    const { s } = await withDigest();
    expect((await createDueDigests(new Date('2026-12-17T01:00:00Z'))).created).toBe(0); // 06:30 in Kolkata
    await setPrefs(s, s.eli.client, {
      quietHours: { enabled: true, start: '14:00', end: '17:00', timezone: 'Asia/Kolkata' },
    });
    expect((await createDueDigests(NOW)).created).toBe(0); // 15:30 is quiet
    expect((await createDueDigests(new Date('2026-12-17T12:00:00Z'))).created).toBe(1); // 17:30
  });

  it('skips an empty digest and records the period, so it is not looked at again', async () => {
    const s = await setup();
    await setPrefs(s, s.eli.client, { digest: 'daily' });
    expect(await createDueDigests(NOW)).toEqual({ created: 0, empty: 1 });
    expect(await createDueDigests(NOW)).toEqual({ created: 0, empty: 0 });
    expect(notificationEmailJobs).toHaveLength(0);
    expect((await prisma.notificationDigestRun.findFirstOrThrow()).status).toBe('skipped');
  });

  it('weekly digests go out from Monday 08:00, once per ISO week', async () => {
    await withDigest('weekly');
    expect((await createDueDigests(new Date('2026-12-14T01:00:00Z'))).created).toBe(0); // Monday 06:30
    expect((await createDueDigests(new Date('2026-12-14T03:00:00Z'))).created).toBe(1); // Monday 08:30
    expect((await prisma.notificationDigestRun.findFirstOrThrow()).periodKey).toBe('2026-W51');
    expect((await createDueDigests(new Date('2026-12-17T10:00:00Z'))).created).toBe(0);
  });

  it('leaves out what the person can no longer open, and sends nothing when nothing is left', async () => {
    const s = await setup();
    const secret = await project(s, 'SEC', { visibility: 'private' });
    const url = `${base(s)}/projects/${secret.id}/members`;
    await s.owner.post(url, { memberId: s.eli.membershipId }).expect(201);
    await s.owner.post(url, { memberId: s.otto.membershipId }).expect(201);
    const i = await issue(s, secret.id, 'Layoff plan');
    await setPrefs(s, s.eli.client, { digest: 'daily' });
    await assign(s, i.id, s.eli.membershipId);
    await drain();
    await createDueDigests(NOW);
    const run = await prisma.notificationDigestRun.findFirstOrThrow();
    expect(run.itemCount).toBe(1);
    await s.owner.delete(`${url}/${s.eli.membershipId}`).expect(200);
    const send = vi.fn(async (_m: Mail) => undefined);
    expect((await deliverDigestEmail(run.id, { number: 1, max: 5 }, send, NOW)).status).toBe('skipped');
    expect(send).not.toHaveBeenCalled();
  });

  it('gives the items back when the digest is turned off before it is sent', async () => {
    const { s } = await withDigest();
    await createDueDigests(NOW);
    const run = await prisma.notificationDigestRun.findFirstOrThrow();
    await setPrefs(s, s.eli.client, { digest: 'off' });
    const send = vi.fn(async (_m: Mail) => undefined);
    expect((await deliverDigestEmail(run.id, { number: 1, max: 5 }, send, NOW)).status).toBe('skipped');
    expect(await prisma.notification.count({ where: { digestRunId: run.id } })).toBe(0);
  });
});

describe('live updates', () => {
  async function cookieFor(email: string) {
    const res = await request(app).post('/api/v1/auth/login').set({ Origin: ORIGIN }).send({ email, password: PASSWORD }).expect(200);
    const raw = (res.headers['set-cookie'] as unknown as string[]).find((c) => c.startsWith(`${env.SESSION_COOKIE_NAME}=`))!;
    return raw.split(';')[0]!;
  }

  it('refuses an anonymous connection, a foreign origin and a signed-out session', async () => {
    const s = await setup();
    expect(await authenticateSocket(undefined, ORIGIN)).toBeNull();
    expect(await authenticateSocket('', ORIGIN)).toBeNull();
    expect(await authenticateSocket(`${env.SESSION_COOKIE_NAME}=not-a-session`, ORIGIN)).toBeNull();

    const cookie = await cookieFor('eli@example.com');
    expect(await authenticateSocket(cookie, ORIGIN)).toEqual({ userId: s.eli.userId });
    expect(await authenticateSocket(cookie, 'https://evil.example')).toBeNull();
    expect(await authenticateSocket(cookie, undefined)).toBeNull();

    await prisma.session.updateMany({ data: { revokedAt: new Date() } });
    expect(await authenticateSocket(cookie, ORIGIN)).toBeNull();
  });

  it('gives each connection its own person and nobody else', async () => {
    const s = await setup();
    const eli = await authenticateSocket(await cookieFor('eli@example.com'), ORIGIN);
    const otto = await authenticateSocket(await cookieFor('otto@example.com'), ORIGIN);
    expect(eli!.userId).toBe(s.eli.userId);
    expect(otto!.userId).toBe(s.otto.userId);
    expect(roomOf(eli!.userId)).not.toBe(roomOf(otto!.userId));
    expect(roomOf(eli!.userId)).toBe(`user:${s.eli.userId}`);
  });

  it('publishes a push for each new in-app notification, with ids only', async () => {
    const { s } = await withAssigned();
    expect(notificationPushes).toHaveLength(1);
    expect(notificationPushes[0]).toMatchObject({
      organizationId: s.org.id,
      memberId: s.eli.membershipId,
      userId: s.eli.userId,
    });
    expect(Object.keys(notificationPushes[0]!).sort()).toEqual(['memberId', 'notificationId', 'organizationId', 'userId']);
  });

  it('pushes the notification and the new count to the person\'s room only', async () => {
    const { s } = await withAssigned();
    const emitted: { room: string; event: string; payload: { notification: { kind: string } } }[] = [];
    const io = { to: (room: string) => ({ emit: (event: string, payload: unknown) => void emitted.push({ room, event, payload: payload as { notification: { kind: string } } }) }) };
    await deliverPush(io, notificationPushes[0]!);
    expect(emitted.map((e) => e.event)).toEqual(['notification:new', 'notification:unread']);
    expect(emitted.every((e) => e.room === `user:${s.eli.userId}`)).toBe(true);
    expect(emitted[0]!.payload.notification.kind).toBe('assignment');
    expect(emitted[1]!.payload).toEqual({ organizationId: s.org.id, unread: 1 });
    // A push that names the wrong person's user pushes nothing.
    emitted.length = 0;
    await deliverPush(io, { ...notificationPushes[0]!, userId: s.otto.userId });
    expect(emitted).toHaveLength(0);
  });
});