import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { RECURRING_MAX_FAILURES } from '@work/shared';
import { createApp } from '../src/app';
import { handleOutboxEvent } from '../src/jobs/outbox';
import { runDueRecurringRules } from '../src/jobs/recurring';
import { prisma } from '../src/lib/prisma';
import {
  activityActions,
  addMember,
  client,
  createOrg,
  resetDatabase,
  resetKeepingUsers,
  signedInClient,
} from './helpers';

// Phase 12A-3. Accounts are made once; every test gets fresh workspaces.
beforeAll(resetDatabase);
beforeEach(resetKeepingUsers);

const at = (iso: string) => new Date(iso);
const base = (orgId: string) => `/organizations/${orgId}`;
const rec = (orgId: string, rest = '') => `${base(orgId)}/recurring${rest}`;

async function setup() {
  const owner = await signedInClient('owner@example.com', 'Olive Owner');
  const org = await createOrg(owner, 'Acme Studio');
  const admin = await addMember(owner, org.id, 'admin@example.com', 'admin', 'Adam Admin');
  const manager = await addMember(owner, org.id, 'manager@example.com', 'manager', 'Mia Manager');
  const employee = await addMember(owner, org.id, 'emp@example.com', 'employee', 'Eli Employee');
  const lead = await addMember(owner, org.id, 'lead@example.com', 'team_lead', 'Lena Lead');
  const viewer = await addMember(owner, org.id, 'viewer@example.com', 'viewer', 'Vera Viewer');
  const ownerMember = await prisma.organizationMember.findFirstOrThrow({
    where: { organizationId: org.id, role: 'owner' },
  });
  return { owner, org, admin, manager, employee, lead, viewer, ownerMemberId: ownerMember.id };
}
type S = Awaited<ReturnType<typeof setup>>;

async function project(s: S, key = 'OPS', extra: object = {}) {
  const res = await s.owner
    .post(`${base(s.org.id)}/projects`, { key, name: `Project ${key}`, ...extra })
    .expect(201);
  return res.body.data.project as { id: string; key: string };
}
async function template(s: S, body: object = {}) {
  const res = await s.owner
    .post(`${base(s.org.id)}/issue-templates`, { name: 'Weekly report', title: 'Report {{date}}', ...body })
    .expect(201);
  return res.body.data.template as { id: string };
}
const input = (projectId: string, templateId: string, extra: object = {}) => ({
  projectId,
  templateId,
  name: 'Daily report',
  kind: 'daily',
  timeOfDay: '09:00',
  startDate: '2027-01-01',
  ...extra,
});
async function makeRule(s: S, projectId: string, templateId: string, extra: object = {}, who = s.owner) {
  const res = await who.post(rec(s.org.id), input(projectId, templateId, extra));
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.data.rule as { id: string; nextDueAt: string; status: string };
}
/** Makes a daily 09:00 UTC rule due for `day` and returns the instant a pass should use. */
async function dueOn(ruleId: string, day: string) {
  await prisma.recurringRule.update({ where: { id: ruleId }, data: { nextDueAt: at(`${day}T09:00:00Z`) } });
  return at(`${day}T09:05:00Z`);
}
const runs = (ruleId: string) =>
  prisma.recurringRun.findMany({ where: { ruleId }, orderBy: { periodKey: 'asc' } });
const issues = (orgId: string) => prisma.issue.findMany({ where: { organizationId: orgId }, orderBy: { number: 'asc' } });
const ruleRow = (id: string) => prisma.recurringRule.findUniqueOrThrow({ where: { id } });

describe('the worker job', () => {
  it('creates one issue when a rule is due and nothing when it is not', async () => {
    const s = await setup();
    const p = await project(s);
    const t = await template(s);
    const rule = await makeRule(s, p.id, t.id);

    // Not due: the pointer is in the future.
    expect((await runDueRecurringRules(at('2026-12-01T00:00:00Z'))).rules).toBe(0);
    expect(await issues(s.org.id)).toHaveLength(0);

    const now = await dueOn(rule.id, '2027-03-10');
    const result = await runDueRecurringRules(now);
    expect(result).toMatchObject({ rules: 1, created: 1, failed: 0 });
    const [issue] = await issues(s.org.id);
    expect(issue!.title).toBe('Report 2027-03-10');
    const [run] = await runs(rule.id);
    expect(run).toMatchObject({ periodKey: '2027-03-10', status: 'created', issueId: issue!.id, issueKey: 'OPS-1' });
    expect((await ruleRow(rule.id)).nextDueAt?.toISOString()).toBe('2027-03-11T09:00:00.000Z');

    // A second pass in the same minute finds nothing due.
    expect((await runDueRecurringRules(now)).rules).toBe(0);
    expect(await issues(s.org.id)).toHaveLength(1);
  });

  it('creates exactly one issue and one run row with two simultaneous passes', async () => {
    const s = await setup();
    const p = await project(s);
    const t = await template(s);
    const rule = await makeRule(s, p.id, t.id);
    const now = await dueOn(rule.id, '2027-03-10');

    await Promise.all([runDueRecurringRules(now), runDueRecurringRules(now)]);

    expect(await issues(s.org.id)).toHaveLength(1);
    const all = await runs(rule.id);
    expect(all).toHaveLength(1);
    expect(all[0]!.status).toBe('created');
    expect((await ruleRow(rule.id)).nextDueAt?.toISOString()).toBe('2027-03-11T09:00:00.000Z');
  });

  it('does not double up after a restart that left a run row and no issue', async () => {
    const s = await setup();
    const p = await project(s);
    const t = await template(s);
    const rule = await makeRule(s, p.id, t.id);
    const now = await dueOn(rule.id, '2027-03-10');
    await prisma.recurringRun.create({
      data: {
        organizationId: s.org.id,
        ruleId: rule.id,
        periodKey: '2027-03-10',
        dueAt: at('2027-03-10T09:00:00Z'),
        status: 'created',
      },
    });

    const result = await runDueRecurringRules(now);
    expect(result.duplicates).toBe(1);
    expect(await issues(s.org.id)).toHaveLength(0);
    expect(await runs(rule.id)).toHaveLength(1);
    // The pointer moved on, so the rule is not found due again.
    expect((await ruleRow(rule.id)).nextDueAt?.toISOString()).toBe('2027-03-11T09:00:00.000Z');
  });

  it('creates only the latest missed period and records the older ones as skipped', async () => {
    const s = await setup();
    const p = await project(s);
    const t = await template(s);
    const rule = await makeRule(s, p.id, t.id);
    await dueOn(rule.id, '2027-03-05');

    const result = await runDueRecurringRules(at('2027-03-09T10:00:00Z'));
    expect(result).toMatchObject({ created: 1, skipped: 4 });
    expect(await issues(s.org.id)).toHaveLength(1);
    const all = await runs(rule.id);
    expect(all.map((r) => [r.periodKey, r.status])).toEqual([
      ['2027-03-05', 'skipped'],
      ['2027-03-06', 'skipped'],
      ['2027-03-07', 'skipped'],
      ['2027-03-08', 'skipped'],
      ['2027-03-09', 'created'],
    ]);
    expect(all[0]!.reason).toContain('Missed');
  });

  it('pauses a rule whose project is archived, with a reason, and creates nothing', async () => {
    const s = await setup();
    const p = await project(s);
    const t = await template(s);
    const rule = await makeRule(s, p.id, t.id);
    const now = await dueOn(rule.id, '2027-03-10');
    await prisma.project.update({ where: { id: p.id }, data: { archivedAt: new Date() } });

    const result = await runDueRecurringRules(now);
    expect(result).toMatchObject({ created: 0, failed: 1, paused: 1 });
    const row = await ruleRow(rule.id);
    expect(row.paused).toBe(true);
    expect(row.pauseReason).toContain('archived');
    expect((await runs(rule.id))[0]).toMatchObject({ status: 'failed' });
    expect(await activityActions(s.org.id)).toContain('recurring.auto_paused');
    // A paused rule is left alone.
    expect((await runDueRecurringRules(at('2027-03-12T10:00:00Z'))).rules).toBe(0);
  });

  it('pauses a rule whose template was deleted', async () => {
    const s = await setup();
    const p = await project(s);
    const t = await template(s);
    const rule = await makeRule(s, p.id, t.id);
    const now = await dueOn(rule.id, '2027-03-10');
    await s.owner.delete(`${base(s.org.id)}/issue-templates/${t.id}`).expect(200);

    await runDueRecurringRules(now);
    const row = await ruleRow(rule.id);
    expect(row.paused).toBe(true);
    expect(row.pauseReason).toContain('template was deleted');
    expect(await issues(s.org.id)).toHaveLength(0);
  });

  it('pauses a rule whose creator is no longer a member', async () => {
    const s = await setup();
    const p = await project(s, 'OPS', { managerId: s.manager.membershipId });
    const t = await template(s);
    const rule = await makeRule(s, p.id, t.id, {}, s.manager.client);
    const now = await dueOn(rule.id, '2027-03-10');
    await prisma.project.update({ where: { id: p.id }, data: { managerId: null } });
    await prisma.organizationMember.delete({ where: { id: s.manager.membershipId } });

    await runDueRecurringRules(now);
    const row = await ruleRow(rule.id);
    expect(row.createdById).toBeNull();
    expect(row.paused).toBe(true);
    expect(row.pauseReason).toContain('no longer in the workspace');
    expect(await issues(s.org.id)).toHaveLength(0);
  });

  it('creates the issue unassigned, with a reason and an audit entry, when the assignee is gone', async () => {
    const s = await setup();
    const p = await project(s);
    const t = await template(s);
    const rule = await makeRule(s, p.id, t.id, { assigneeId: s.employee.membershipId });
    const now = await dueOn(rule.id, '2027-03-10');
    await prisma.organizationMember.delete({ where: { id: s.employee.membershipId } });

    const result = await runDueRecurringRules(now);
    expect(result.created).toBe(1);
    const [issue] = await issues(s.org.id);
    expect(issue!.assigneeId).toBeNull();
    const [run] = await runs(rule.id);
    expect(run!.status).toBe('created');
    expect(run!.reason).toContain('no longer in the workspace');
    expect(await activityActions(s.org.id)).toContain('recurring.assignee_skipped');
    expect((await ruleRow(rule.id)).paused).toBe(false);
  });

  it('assigns the fixed assignee and reviewer while they are eligible, like a normal create', async () => {
    const s = await setup();
    const p = await project(s);
    const t = await template(s);
    const rule = await makeRule(s, p.id, t.id, {
      assigneeId: s.employee.membershipId,
      reviewerId: s.manager.membershipId,
    });
    await runDueRecurringRules(await dueOn(rule.id, '2027-03-10'));

    const [issue] = await issues(s.org.id);
    expect(issue).toMatchObject({
      number: 1,
      assigneeId: s.employee.membershipId,
      reviewerId: s.manager.membershipId,
      reporterId: s.ownerMemberId,
    });
    // History, audit and outbox rows are the ones a normal create writes.
    expect(await prisma.issueStatusHistory.count({ where: { issueId: issue!.id, fromStatusId: null } })).toBe(1);
    const actions = await activityActions(s.org.id);
    expect(actions).toEqual(expect.arrayContaining(['issue.created', 'issue.assigned']));
    expect(await prisma.outboxEvent.count({ where: { organizationId: s.org.id, type: 'issue.assigned' } })).toBe(1);
    // The next issue takes the next number.
    await dueOn(rule.id, '2027-03-11');
    await runDueRecurringRules(at('2027-03-11T09:05:00Z'));
    expect((await issues(s.org.id)).map((i) => i.number)).toEqual([1, 2]);
  });

  it('records a failed run when a required custom field has no value, and counts it', async () => {
    const s = await setup();
    const p = await project(s);
    const t = await template(s);
    const rule = await makeRule(s, p.id, t.id);
    await s.owner
      .post(`${base(s.org.id)}/custom-fields`, { name: 'Customer', type: 'text', required: true })
      .expect(201);

    const result = await runDueRecurringRules(await dueOn(rule.id, '2027-03-10'));
    expect(result).toMatchObject({ created: 0, failed: 1, paused: 0 });
    expect(await issues(s.org.id)).toHaveLength(0);
    const [run] = await runs(rule.id);
    expect(run).toMatchObject({ status: 'failed' });
    expect(run!.reason).toContain('Customer');
    expect(await prisma.project.findUniqueOrThrow({ where: { id: p.id } })).toMatchObject({ issueCounter: 0 });
    expect(await ruleRow(rule.id)).toMatchObject({ consecutiveFailures: 1, paused: false });
  });

  it('pauses after five failures in a row and tells the creator', async () => {
    const s = await setup();
    const p = await project(s);
    const t = await template(s);
    const rule = await makeRule(s, p.id, t.id);
    await s.owner
      .post(`${base(s.org.id)}/custom-fields`, { name: 'Customer', type: 'text', required: true })
      .expect(201);

    for (let i = 0; i < RECURRING_MAX_FAILURES; i++) {
      const day = `2027-03-${String(10 + i).padStart(2, '0')}`;
      await runDueRecurringRules(await dueOn(rule.id, day));
    }
    const row = await ruleRow(rule.id);
    expect(row).toMatchObject({ paused: true, consecutiveFailures: RECURRING_MAX_FAILURES });
    expect(row.pauseReason).toContain('5 failed runs');
    expect(await activityActions(s.org.id)).toContain('recurring.auto_paused');

    const event = await prisma.outboxEvent.findFirstOrThrow({
      where: { organizationId: s.org.id, type: 'recurring.auto_paused' },
    });
    await handleOutboxEvent(event.id);
    const notes = await prisma.notification.findMany({ where: { organizationId: s.org.id, kind: 'recurring' } });
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({ memberId: s.ownerMemberId, projectId: p.id });
    // Handling the event again does not notify twice.
    await handleOutboxEvent(event.id);
    expect(await prisma.notification.count({ where: { organizationId: s.org.id, kind: 'recurring' } })).toBe(1);
  });

  it('resets the failure counter after a success', async () => {
    const s = await setup();
    const p = await project(s);
    const t = await template(s);
    const rule = await makeRule(s, p.id, t.id);
    await prisma.recurringRule.update({ where: { id: rule.id }, data: { consecutiveFailures: 3 } });
    await runDueRecurringRules(await dueOn(rule.id, '2027-03-10'));
    expect(await ruleRow(rule.id)).toMatchObject({ consecutiveFailures: 0, lastRunStatus: 'created' });
  });

  it('stops after the end date', async () => {
    const s = await setup();
    const p = await project(s);
    const t = await template(s);
    const rule = await makeRule(s, p.id, t.id, { endDate: '2027-03-10' });
    await runDueRecurringRules(await dueOn(rule.id, '2027-03-10'));
    const row = await ruleRow(rule.id);
    expect(row.nextDueAt).toBeNull();
    expect((await runDueRecurringRules(at('2027-04-01T00:00:00Z'))).rules).toBe(0);
    expect(await issues(s.org.id)).toHaveLength(1);
    const got = await s.owner.get(rec(s.org.id, `/${rule.id}`)).expect(200);
    expect(got.body.data.rule.status).toBe('ended');
  });
});

describe('endpoints', () => {
  it('lets owners, admins and managers in their project manage rules; others get 403', async () => {
    const s = await setup();
    const p = await project(s, 'OPS', { managerId: s.manager.membershipId });
    const t = await template(s);
    for (const who of [s.owner, s.admin.client, s.manager.client]) {
      const res = await who.post(rec(s.org.id), input(p.id, t.id));
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      expect((await who.get(rec(s.org.id))).status).toBe(200);
    }
    for (const who of [s.lead.client, s.employee.client, s.viewer.client]) {
      expect((await who.post(rec(s.org.id), input(p.id, t.id))).status).toBe(403);
      expect((await who.get(rec(s.org.id))).status).toBe(403);
    }
  });

  it('creates, reads, updates, pauses, resumes and deletes, writing an audit entry each time', async () => {
    const s = await setup();
    const p = await project(s);
    const t = await template(s);
    const rule = await makeRule(s, p.id, t.id, { kind: 'weekly', weekdays: [1, 4] });
    const path = rec(s.org.id, `/${rule.id}`);

    const got = (await s.owner.get(path).expect(200)).body.data.rule;
    expect(got).toMatchObject({ name: 'Daily report', status: 'active', summary: 'Every Mon, Thu at 09:00' });
    expect(got.schedule.timeZone).toBe('UTC');

    await s.owner.put(path, input(p.id, t.id, { name: 'Renamed', kind: 'monthly_last_day' })).expect(200);
    expect((await s.owner.get(path).expect(200)).body.data.rule.name).toBe('Renamed');
    expect((await s.owner.post(`${path}/pause`).expect(200)).body.data.rule.status).toBe('paused');
    expect((await s.owner.post(`${path}/resume`).expect(200)).body.data.rule.status).toBe('active');
    await s.owner.delete(path).expect(200);
    await s.owner.get(path).expect(404);
    expect((await s.owner.get(rec(s.org.id)).expect(200)).body.data.rules).toHaveLength(0);

    expect(await activityActions(s.org.id)).toEqual(
      expect.arrayContaining([
        'recurring.created',
        'recurring.updated',
        'recurring.paused',
        'recurring.resumed',
        'recurring.deleted',
      ]),
    );
  });

  it('refuses a bad schedule with a message per field', async () => {
    const s = await setup();
    const p = await project(s);
    const t = await template(s);
    const res = await s.owner.post(rec(s.org.id), input(p.id, t.id, { kind: 'weekly', weekdays: [] }));
    expect(res.status).toBe(422);
    expect(res.body.error.errors).toHaveProperty('weekdays');
    const bad = await s.owner.post(rec(s.org.id), input(p.id, t.id, { startDate: '2027-02-30' }));
    expect(bad.status).toBe(422);
  });

  it('answers 404 to strangers and to another workspace, never leaking a rule', async () => {
    const s = await setup();
    const p = await project(s);
    const t = await template(s);
    const rule = await makeRule(s, p.id, t.id);

    const stranger = await signedInClient('stranger@example.com', 'Sam Stranger');
    expect((await stranger.get(rec(s.org.id))).status).toBe(404);
    expect((await stranger.get(rec(s.org.id, `/${rule.id}`))).status).toBe(404);

    // Another workspace's owner: the rule id means nothing there, and its template cannot be used here.
    const otherOrg = await createOrg(stranger, 'Other Org');
    for (const call of [
      stranger.get(rec(otherOrg.id, `/${rule.id}`)),
      stranger.put(rec(otherOrg.id, `/${rule.id}`), input(p.id, t.id)),
      stranger.delete(rec(otherOrg.id, `/${rule.id}`)),
      stranger.post(rec(otherOrg.id, `/${rule.id}/run-now`)),
      stranger.get(rec(otherOrg.id, `/${rule.id}/runs`)),
    ]) {
      expect((await call).status).toBe(404);
    }
    const res = await stranger.post(rec(otherOrg.id), input(p.id, t.id));
    expect(res.status).toBe(404); // the project is not theirs
    expect(await prisma.recurringRule.count({ where: { organizationId: otherOrg.id } })).toBe(0);
  });

  it('keeps private projects private: no rule, no listing, no run for someone who cannot open one', async () => {
    const s = await setup();
    const priv = await project(s, 'SEC', { visibility: 'private' });
    const pub = await project(s, 'PUB');
    const t = await template(s);
    const rule = await makeRule(s, priv.id, t.id);
    await makeRule(s, pub.id, t.id, { name: 'Public one' });

    // A manager who is not on the private project, nor on the public one.
    expect((await s.manager.client.post(rec(s.org.id), input(priv.id, t.id))).status).toBe(404);
    expect((await s.manager.client.get(rec(s.org.id, `/${rule.id}`))).status).toBe(404);
    expect((await s.manager.client.get(rec(s.org.id))).body.data.rules).toHaveLength(0);
    expect((await s.manager.client.post(rec(s.org.id, `/${rule.id}/run-now`))).status).toBe(404);
    // Owners and admins see both.
    expect((await s.admin.client.get(rec(s.org.id))).body.data.rules).toHaveLength(2);
  });

  it('lets a manager in a project see only the rules of the projects they belong to', async () => {
    const s = await setup();
    const mine = await project(s, 'MINE', { managerId: s.manager.membershipId });
    const other = await project(s, 'OTHR');
    const t = await template(s);
    await makeRule(s, mine.id, t.id, { name: 'Mine' });
    const hidden = await makeRule(s, other.id, t.id, { name: 'Other' });
    const list = (await s.manager.client.get(rec(s.org.id)).expect(200)).body.data.rules as { name: string }[];
    expect(list.map((r) => r.name)).toEqual(['Mine']);
    expect((await s.manager.client.delete(rec(s.org.id, `/${hidden.id}`))).status).toBe(404);
  });

  it('runs now once per period and refuses a second run with a clear message', async () => {
    const s = await setup();
    const p = await project(s);
    const t = await template(s);
    const rule = await makeRule(s, p.id, t.id);
    const first = await s.owner.post(rec(s.org.id, `/${rule.id}/run-now`));
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    expect(first.body.data.run).toMatchObject({ status: 'created', trigger: 'manual', issueKey: 'OPS-1' });
    const second = await s.owner.post(rec(s.org.id, `/${rule.id}/run-now`));
    expect(second.status).toBe(409);
    expect(second.body.error.code).toBe('RECURRING_ALREADY_RAN');
    expect(second.body.error.message).toContain('once per period');
    expect(await issues(s.org.id)).toHaveLength(1);
    expect(await activityActions(s.org.id)).toContain('recurring.run_now');

    // The worker later finds the same period already done and adds nothing.
    const row = await ruleRow(rule.id);
    await prisma.recurringRule.update({ where: { id: rule.id }, data: { nextDueAt: at('2027-01-01T09:00:00Z') } });
    await runDueRecurringRules(at('2027-01-01T09:05:00Z'));
    const keys = (await runs(rule.id)).map((r) => r.periodKey);
    expect(new Set(keys).size).toBe(keys.length);
    expect(row.paused).toBe(false);

    const history = await s.owner.get(rec(s.org.id, `/${rule.id}/runs`)).expect(200);
    expect(history.body.data.total).toBeGreaterThan(0);
    expect(history.body.data.items[0]).toHaveProperty('periodKey');
  });

  it('refuses run now on a paused rule', async () => {
    const s = await setup();
    const p = await project(s);
    const t = await template(s);
    const rule = await makeRule(s, p.id, t.id);
    await s.owner.post(rec(s.org.id, `/${rule.id}/pause`)).expect(200);
    const res = await s.owner.post(rec(s.org.id, `/${rule.id}/run-now`));
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('RECURRING_PAUSED');
  });

  it('rate limits run now', async () => {
    const s = await setup();
    const p = await project(s);
    const t = await template(s);
    const rule = await makeRule(s, p.id, t.id);
    // A second app with the limiters on; the shared test app has them off.
    const limited = client(createApp({ rateLimit: { enabled: true, store: 'memory' } }));
    await limited.post('/auth/login', { email: 'owner@example.com', password: 'correct horse battery' }).expect(200);
    let last = 0;
    for (let i = 0; i < 21; i++) last = (await limited.post(rec(s.org.id, `/${rule.id}/run-now`))).status;
    expect(last).toBe(429);
  });
});
