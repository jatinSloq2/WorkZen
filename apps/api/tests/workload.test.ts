import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { addMember, createOrg, openRules, resetDatabase, resetKeepingUsers, signedInClient } from './helpers';

// The accounts of this file are made once and reused; every test still gets fresh workspaces.
beforeAll(resetDatabase);
beforeEach(resetKeepingUsers);

/**
 * Reference week: Monday 2027-03-01 to Sunday 2027-03-07. Ann works 40 hours, Monday to Friday,
 * which is 8 hours a day.
 */
const WEEK = '?range=week&date=2027-03-03';

async function setup() {
  const owner = await signedInClient('owner@example.com', 'Olive Owner');
  const org = await createOrg(owner, 'Acme Studio', { timezone: 'Asia/Kolkata' });
  const admin = await addMember(owner, org.id, 'admin@example.com', 'admin', 'Adam Admin');
  const manager = await addMember(owner, org.id, 'manager@example.com', 'manager', 'Mia Manager');
  const lead = await addMember(owner, org.id, 'lead@example.com', 'team_lead', 'Lena Lead');
  const ann = await addMember(owner, org.id, 'ann@example.com', 'employee', 'Ann Employee');
  const bob = await addMember(owner, org.id, 'bob@example.com', 'employee', 'Bob Employee');
  const viewer = await addMember(owner, org.id, 'viewer@example.com', 'viewer', 'Vera Viewer');
  const base = `/organizations/${org.id}`;

  // Lena leads Alpha, which has Ann. Bob is in no team.
  const team = (
    await owner
      .post(`${base}/teams`, { name: 'Alpha', leadMemberIds: [lead.membershipId] })
      .expect(201)
  ).body.data.team;
  await owner.post(`${base}/teams/${team.id}/members`, { memberId: ann.membershipId }).expect(201);

  // WEB is public and managed by Mia, with Ann and Bob in it.
  const web = (
    await owner
      .post(`${base}/projects`, { key: 'WEB', name: 'Website', managerId: manager.membershipId })
      .expect(201)
  ).body.data.project;
  for (const who of [ann, bob]) {
    await owner
      .post(`${base}/projects/${web.id}/members`, { memberId: who.membershipId })
      .expect(201);
  }
  for (const who of [ann, bob]) {
    await owner
      .put(`${base}/people/${who.membershipId}/capacity`, {
        hoursPerWeek: 40,
        effectiveFrom: '2027-01-01',
      })
      .expect(200);
  }
  return { owner, org, base, admin, manager, lead, ann, bob, viewer, team, web };
}
type S = Awaited<ReturnType<typeof setup>>;

async function issue(s: S, projectId: string, title: string, extra: object) {
  const res = await s.owner.post(`${s.base}/issues`, { projectId, title, ...extra }).expect(201);
  return res.body.data.issue as { id: string; key: string };
}

async function workload(s: S, who: { client: typeof s.owner }, qs = WEEK) {
  const res = await who.client.get(`${s.base}/workload${qs}`).expect(200);
  return res.body.data.workload as {
    scope: string;
    partialView: boolean;
    people: {
      member: { id: string; name: string };
      availableHours: number;
      holidayHours: number;
      leaveHours: number;
      remainingHours: number;
      utilization: number | null;
      label: string;
      counted: { key: string }[];
      unestimated: { key: string }[];
      noDueDate: { key: string }[];
      overdue: { key: string; estimateHours: number | null }[];
      withOpenChildren: { key: string }[];
    }[];
    teams: {
      team: { name: string };
      availableHours: number;
      remainingHours: number;
      label: string;
    }[];
    assignees: { id: string }[];
  };
}
const forPerson = (w: Awaited<ReturnType<typeof workload>>, id: string) =>
  w.people.find((p) => p.member.id === id)!;

describe('the numbers, worked by hand', () => {
  it('follows a holiday week and a leave week for one person', async () => {
    const s = await setup();
    const a = await issue(s, s.web.id, 'Build the header', {
      assigneeId: s.ann.membershipId,
      estimateHours: 20,
      dueDate: '2027-03-04',
    });
    await issue(s, s.web.id, 'Write the footer', {
      assigneeId: s.ann.membershipId,
      estimateHours: 8,
      dueDate: '2027-03-05',
    });
    const loose = await issue(s, s.web.id, 'Pick the fonts', {
      assigneeId: s.ann.membershipId,
      dueDate: '2027-03-02',
    });
    await issue(s, s.web.id, 'Someday polish', {
      assigneeId: s.ann.membershipId,
      estimateHours: 5,
    });
    await issue(s, s.web.id, 'Next week', {
      assigneeId: s.ann.membershipId,
      estimateHours: 5,
      dueDate: '2027-03-09',
    });

    // Ordinary week: 40 hours available, 28 due. That is exactly 70%, so balanced.
    let ann = forPerson(await workload(s, s.admin), s.ann.membershipId);
    expect(ann).toMatchObject({
      availableHours: 40,
      remainingHours: 28,
      utilization: 70,
      label: 'balanced',
    });
    expect(ann.counted.map((i) => i.key).sort()).toEqual(['WEB-1', 'WEB-2']);
    // The unestimated issue is listed apart and adds nothing; the undated one is listed too.
    expect(ann.unestimated.map((i) => i.key)).toEqual([loose.key]);
    expect(ann.noDueDate).toHaveLength(1);

    // Holiday on Wednesday, in the workspace calendar and again in Alpha's: counted once.
    const company = (
      await s.owner.post(`${s.base}/holidays/calendars`, { name: 'Company' }).expect(201)
    ).body.data.calendar;
    const alpha = (
      await s.owner
        .post(`${s.base}/holidays/calendars`, { name: 'Alpha', teamId: s.team.id })
        .expect(201)
    ).body.data.calendar;
    for (const c of [company, alpha]) {
      await s.owner
        .post(`${s.base}/holidays/calendars/${c.id}/holidays`, { date: '2027-03-03', name: 'Holi' })
        .expect(201);
    }
    ann = forPerson(await workload(s, s.admin), s.ann.membershipId);
    expect(ann).toMatchObject({
      availableHours: 32,
      holidayHours: 8,
      remainingHours: 28,
      utilization: 87.5,
      label: 'balanced',
    });
    // Bob is not in Alpha, so he gets the company holiday once as well.
    expect(forPerson(await workload(s, s.admin), s.bob.membershipId).availableHours).toBe(32);

    // A pending request changes nothing. Approved, Monday off takes 8 more hours: 40 - 8 - 8 = 24.
    const entry = (
      await s.ann.client
        .post(`${s.base}/time-off`, { startDate: '2027-03-01', endDate: '2027-03-01' })
        .expect(201)
    ).body.data.entry;
    expect(forPerson(await workload(s, s.admin), s.ann.membershipId).availableHours).toBe(32);
    await s.admin.client
      .post(`${s.base}/time-off/${entry.id}/decision`, { decision: 'approved' })
      .expect(200);
    ann = forPerson(await workload(s, s.admin), s.ann.membershipId);
    expect(ann).toMatchObject({
      availableHours: 24,
      leaveHours: 8,
      remainingHours: 28,
      utilization: 116.7,
      label: 'over',
    });
    expect(a.key).toBe('WEB-1');
  });

  it('lists overdue work apart, with its estimate, and never counts it', async () => {
    const s = await setup();
    await issue(s, s.web.id, 'This week', {
      assigneeId: s.ann.membershipId,
      estimateHours: 20,
      dueDate: '2027-03-04',
    });
    const late = await issue(s, s.web.id, 'Late and estimated', {
      assigneeId: s.ann.membershipId,
      estimateHours: 6,
      dueDate: '2027-02-26',
    });
    const lateNone = await issue(s, s.web.id, 'Late, no estimate', {
      assigneeId: s.ann.membershipId,
      dueDate: '2027-02-20',
    });
    const done = await issue(s, s.web.id, 'Late but finished', {
      assigneeId: s.ann.membershipId,
      estimateHours: 9,
      dueDate: '2027-02-10',
    });
    // Backlog to Done in one move is a Phase 7 rule violation, so open the rules first.
    await openRules(s.org.id);
    const statuses = (await s.owner.get(`${s.base}/issues/meta`).expect(200)).body.data
      .statuses as { id: string; category: string }[];
    await s.owner
      .post(`${s.base}/issues/${done.id}/transition`, {
        statusId: statuses.find((x) => x.category === 'done')!.id,
      })
      .expect(200);

    // 20 of 40 is 50%. The 6 overdue hours are not added, and the unestimated one is not zero.
    for (const who of [s.admin, s.manager]) {
      const ann = forPerson(await workload(s, who), s.ann.membershipId);
      expect(ann).toMatchObject({ remainingHours: 20, utilization: 50, label: 'under' });
      expect(ann.counted).toHaveLength(1);
      expect(ann.overdue).toEqual([
        expect.objectContaining({ key: lateNone.key, estimateHours: null }),
        expect.objectContaining({ key: late.key, estimateHours: 6 }),
      ]);
    }
  });

  it('counts a parent through its children and never twice', async () => {
    const s = await setup();
    const parent = await issue(s, s.web.id, 'Parent', {
      assigneeId: s.ann.membershipId,
      estimateHours: 30,
      dueDate: '2027-03-03',
    });
    const child = (title: string, estimateHours: number, dueDate: string) =>
      issue(s, s.web.id, title, {
        parentId: parent.id,
        assigneeId: s.ann.membershipId,
        estimateHours,
        dueDate,
      });
    const c1 = await child('Child one', 10, '2027-03-02');
    const c2 = await child('Child two', 8, '2027-03-04');

    // 10 + 8 = 18 of 40 is 45%. Counting the parent's 30 too would have been 120%.
    let ann = forPerson(await workload(s, s.admin), s.ann.membershipId);
    expect(ann).toMatchObject({ remainingHours: 18, utilization: 45, label: 'under' });
    expect(ann.counted.map((i) => i.key).sort()).toEqual([c1.key, c2.key].sort());
    expect(ann.withOpenChildren.map((i) => i.key)).toEqual([parent.key]);

    // The warning does not add a parent's hours either.
    const check = (
      await s.admin.client
        .get(
          `${s.base}/workload/assign-check?assigneeId=${s.bob.membershipId}&issueId=${parent.id}`,
        )
        .expect(200)
    ).body.data.check;
    expect(check).toMatchObject({ counts: false, reason: 'has_open_children', warn: false });

    // Once both children are Done the parent is an ordinary issue: 30 of 40 is 75%.
    // Backlog to Done in one move is a Phase 7 rule violation, so open the rules first.
    await openRules(s.org.id);
    const statuses = (await s.owner.get(`${s.base}/issues/meta`).expect(200)).body.data
      .statuses as { id: string; category: string }[];
    const doneId = statuses.find((x) => x.category === 'done')!.id;
    for (const c of [c1, c2]) {
      await s.owner.post(`${s.base}/issues/${c.id}/transition`, { statusId: doneId }).expect(200);
    }
    ann = forPerson(await workload(s, s.admin), s.ann.membershipId);
    expect(ann).toMatchObject({ remainingHours: 30, utilization: 75, label: 'balanced' });
    expect(ann.counted.map((i) => i.key)).toEqual([parent.key]);
    expect(ann.withOpenChildren).toEqual([]);
  });

  it('shows on leave, not a percentage, when the whole week is off', async () => {
    const s = await setup();
    await issue(s, s.web.id, 'Something', {
      assigneeId: s.bob.membershipId,
      estimateHours: 4,
      dueDate: '2027-03-04',
    });
    const entry = (
      await s.bob.client
        .post(`${s.base}/time-off`, { startDate: '2027-03-01', endDate: '2027-03-07' })
        .expect(201)
    ).body.data.entry;
    await s.admin.client
      .post(`${s.base}/time-off/${entry.id}/decision`, { decision: 'approved' })
      .expect(200);
    const bob = forPerson(await workload(s, s.admin), s.bob.membershipId);
    expect(bob).toMatchObject({ availableHours: 0, label: 'on_leave', utilization: null });
    expect(bob.remainingHours).toBe(4);
  });

  it('says no capacity, not on leave, for someone with none set', async () => {
    const s = await setup();
    const w = await workload(s, s.admin);
    expect(forPerson(w, s.manager.membershipId)).toMatchObject({
      label: 'no_capacity',
      utilization: null,
    });
  });

  it('uses the working days in the capacity record', async () => {
    const s = await setup();
    await s.admin.client
      .put(`${s.base}/people/${s.ann.membershipId}/capacity`, {
        hoursPerWeek: 30,
        effectiveFrom: '2027-02-01',
        workingDays: [2, 3, 4, 5, 6],
      })
      .expect(200);
    // 30 hours over Tuesday to Saturday is 6 a day. A Monday holiday takes nothing off.
    const company = (
      await s.owner.post(`${s.base}/holidays/calendars`, { name: 'Company' }).expect(201)
    ).body.data.calendar;
    for (const date of ['2027-03-01', '2027-03-06']) {
      await s.owner
        .post(`${s.base}/holidays/calendars/${company.id}/holidays`, { date, name: date })
        .expect(201);
    }
    const ann = forPerson(await workload(s, s.admin), s.ann.membershipId);
    expect(ann).toMatchObject({ availableHours: 24, holidayHours: 6 });
  });

  it('keeps working days when only the hours change, and defaults old entries to Monday to Friday', async () => {
    const s = await setup();
    const path = `${s.base}/people/${s.ann.membershipId}/capacity`;
    const first = (
      await s.admin.client
        .put(path, { hoursPerWeek: 20, effectiveFrom: '2027-04-01', workingDays: [1, 3, 5] })
        .expect(200)
    ).body.data.capacity;
    expect(
      first.entries.find((e: { effectiveFrom: string }) => e.effectiveFrom === '2027-04-01')
        .workingDays,
    ).toEqual([1, 3, 5]);
    const again = (
      await s.admin.client.put(path, { hoursPerWeek: 24, effectiveFrom: '2027-04-01' }).expect(200)
    ).body.data.capacity;
    const row = again.entries.find(
      (e: { effectiveFrom: string }) => e.effectiveFrom === '2027-04-01',
    );
    expect(row).toMatchObject({ hoursPerWeek: 24, workingDays: [1, 3, 5] });
    const old = again.entries.find(
      (e: { effectiveFrom: string }) => e.effectiveFrom === '2027-01-01',
    );
    expect(old.workingDays).toEqual([1, 2, 3, 4, 5]);
    await s.admin.client
      .put(path, { hoursPerWeek: 24, effectiveFrom: '2027-05-01', workingDays: [] })
      .expect(422);
  });

  it('measures a month by its own days', async () => {
    const s = await setup();
    const w = await workload(s, s.admin, '?range=month&date=2027-03-17');
    expect(w).toBeTruthy();
    // 23 working days of 8 hours.
    expect(forPerson(w, s.ann.membershipId).availableHours).toBe(184);
  });
});

describe('who sees whose workload', () => {
  it('scopes people by role, and keeps viewers out', async () => {
    const s = await setup();
    const names = async (who: { client: typeof s.owner }) =>
      (await workload(s, who)).people.map((p) => p.member.name).sort();

    const everyone = [
      'Adam Admin',
      'Ann Employee',
      'Bob Employee',
      'Lena Lead',
      'Mia Manager',
      'Olive Owner',
    ];
    expect(await names(s.admin)).toEqual(everyone);
    expect(await names({ client: s.owner })).toEqual(everyone);
    // Mia manages WEB: herself, its owner, Ann and Bob.
    expect(await names(s.manager)).toEqual([
      'Ann Employee',
      'Bob Employee',
      'Mia Manager',
      'Olive Owner',
    ]);
    // Lena leads Alpha: herself and Ann, not Bob.
    expect(await names(s.lead)).toEqual(['Ann Employee', 'Lena Lead']);
    expect(await names(s.ann)).toEqual(['Ann Employee']);
    expect(await names(s.bob)).toEqual(['Bob Employee']);
    await s.viewer.client.get(`${s.base}/workload${WEEK}`).expect(403);
  });

  it('shows team totals only to people who see every member of the team', async () => {
    const s = await setup();
    await issue(s, s.web.id, 'Task', {
      assigneeId: s.ann.membershipId,
      estimateHours: 20,
      dueDate: '2027-03-04',
    });
    const asLead = await workload(s, s.lead);
    expect(asLead.teams).toHaveLength(1);
    // Lena has no capacity set, so only Ann's 40 hours and 20 due are in the team's numbers.
    expect(asLead.teams[0]).toMatchObject({
      team: { name: 'Alpha' },
      availableHours: 40,
      remainingHours: 20,
      label: 'under',
    });
    expect((await workload(s, s.admin)).teams.map((t) => t.team.name)).toEqual(['Alpha']);
    expect((await workload(s, s.manager)).teams).toEqual([]);
    expect((await workload(s, s.ann)).teams).toEqual([]);
  });

  it('keeps private project issues out of the numbers of people who cannot see them', async () => {
    const s = await setup();
    await issue(s, s.web.id, 'Public work', {
      assigneeId: s.ann.membershipId,
      estimateHours: 10,
      dueDate: '2027-03-02',
    });
    const secret = (
      await s.owner
        .post(`${s.base}/projects`, { key: 'SEC', name: 'Secret', visibility: 'private' })
        .expect(201)
    ).body.data.project;
    await s.owner
      .post(`${s.base}/projects/${secret.id}/members`, { memberId: s.ann.membershipId })
      .expect(201);
    const hidden = await issue(s, secret.id, 'Hidden work', {
      assigneeId: s.ann.membershipId,
      estimateHours: 6,
      dueDate: '2027-03-03',
    });

    const keysFor = async (who: { client: typeof s.owner }) => {
      const p = forPerson(await workload(s, who), s.ann.membershipId);
      return { remaining: p.remainingHours, keys: p.counted.map((i) => i.key) };
    };
    // Owner, admin and Ann herself can open SEC, so the work counts.
    for (const who of [{ client: s.owner }, s.admin, s.ann]) {
      expect(await keysFor(who)).toEqual({ remaining: 16, keys: ['WEB-1', hidden.key] });
    }
    // Mia and Lena are not in SEC: they see Ann's public work only, and never its key or title.
    for (const who of [s.manager, s.lead]) {
      expect(await keysFor(who)).toEqual({ remaining: 10, keys: ['WEB-1'] });
      const raw = JSON.stringify(await workload(s, who));
      expect(raw).not.toContain('Hidden work');
      expect(raw).not.toContain('SEC-');
    }
    expect((await workload(s, s.manager)).partialView).toBe(true);
    expect((await workload(s, s.admin)).partialView).toBe(false);
  });

  it('never leaves another organization visible, in either direction', async () => {
    const s = await setup();
    const other = await signedInClient('other@example.com', 'Otto Other');
    const otherOrg = await createOrg(other, 'Other Co');
    await other.get(`${s.base}/workload${WEEK}`).expect(404);
    await other.get(`${s.base}/workload/assign-check?assigneeId=${s.ann.membershipId}`).expect(404);

    const mine = (await other.get(`/organizations/${otherOrg.id}/workload${WEEK}`).expect(200)).body
      .data.workload;
    expect(mine.people.map((p: { member: { name: string } }) => p.member.name)).toEqual([
      'Otto Other',
    ]);
    // Someone else's member id is simply not a member here.
    await other
      .get(`/organizations/${otherOrg.id}/workload/assign-check?assigneeId=${s.ann.membershipId}`)
      .expect(422);
  });
});

describe('reassigning and the overload warning', () => {
  it('warns before assigning, with the projected utilization, and never blocks', async () => {
    const s = await setup();
    await issue(s, s.web.id, 'Big task', {
      assigneeId: s.ann.membershipId,
      estimateHours: 30,
      dueDate: '2027-03-02',
    });
    const spare = await issue(s, s.web.id, 'One more', { estimateHours: 8, dueDate: '2027-03-05' });
    const check = async (who: { client: typeof s.owner }, qs: string) =>
      (await who.client.get(`${s.base}/workload/assign-check?${qs}`).expect(200)).body.data.check;

    // Ann is at 75% (30 of 40). Adding 8 hours makes it 38 of 40, which is 95%: near capacity.
    const near = await check(s.admin, `assigneeId=${s.ann.membershipId}&issueId=${spare.id}`);
    expect(near).toMatchObject({
      detailed: true,
      counts: true,
      currentLabel: 'balanced',
      currentUtilization: 75,
      projectedLabel: 'near',
      projectedUtilization: 95,
      projectedRemainingHours: 38,
      warn: true,
    });
    // Estimates given directly work for an issue that does not exist yet: 12 more is 105%.
    const over = await check(
      s.admin,
      `assigneeId=${s.ann.membershipId}&estimateHours=12&dueDate=2027-03-05`,
    );
    expect(over).toMatchObject({ projectedLabel: 'over', projectedUtilization: 105, warn: true });
    // Bob is free: no warning.
    expect(
      await check(s.admin, `assigneeId=${s.bob.membershipId}&issueId=${spare.id}`),
    ).toMatchObject({ projectedLabel: 'under', warn: false });
    // An issue without an estimate adds nothing, and says so.
    expect(
      await check(s.admin, `assigneeId=${s.ann.membershipId}&dueDate=2027-03-05`),
    ).toMatchObject({ counts: false, reason: 'no_estimate', warn: false });

    // The warning is advice only: the assignment still goes through, and the log notes it.
    await s.admin.client
      .post(`${s.base}/issues/${spare.id}/assign`, { assigneeId: s.ann.membershipId })
      .expect(200);
    const logged = await prisma.activityLog.findFirstOrThrow({
      where: { organizationId: s.org.id, action: 'issue.assigned', resourceId: spare.id },
    });
    expect(logged.metadata).toMatchObject({ capacity: { label: 'near', warn: true } });
  });

  it('does not count the issue twice when it already belongs to the assignee', async () => {
    const s = await setup();
    const mine = await issue(s, s.web.id, 'Already hers', {
      assigneeId: s.ann.membershipId,
      estimateHours: 30,
      dueDate: '2027-03-02',
    });
    const c = (
      await s.admin.client
        .get(`${s.base}/workload/assign-check?assigneeId=${s.ann.membershipId}&issueId=${mine.id}`)
        .expect(200)
    ).body.data.check;
    expect(c).toMatchObject({ currentUtilization: 0, projectedUtilization: 75 });
  });

  it('gives only the band to someone who may not see the assignee’s hours', async () => {
    const s = await setup();
    await issue(s, s.web.id, 'Big task', {
      assigneeId: s.bob.membershipId,
      estimateHours: 38,
      dueDate: '2027-03-02',
    });
    // Lena leads Alpha, which does not include Bob. She may still assign inside her team only,
    // so the check for Bob is refused at the assign step; the numbers are hidden regardless.
    const res = await s.lead.client
      .get(
        `${s.base}/workload/assign-check?assigneeId=${s.bob.membershipId}&estimateHours=4&dueDate=2027-03-03`,
      )
      .expect(200);
    expect(res.body.data.check).toMatchObject({
      detailed: false,
      availableHours: null,
      projectedUtilization: null,
      projectedLabel: 'over',
    });
    await s.viewer.client
      .get(`${s.base}/workload/assign-check?assigneeId=${s.bob.membershipId}`)
      .expect(403);
  });

  it('reassigns with the existing assign endpoint, and the numbers move', async () => {
    const s = await setup();
    const task = await issue(s, s.web.id, 'Move me', {
      assigneeId: s.ann.membershipId,
      estimateHours: 16,
      dueDate: '2027-03-04',
    });
    const w = await workload(s, s.manager);
    expect(forPerson(w, s.ann.membershipId).counted[0]).toMatchObject({ key: task.key });
    expect(w.assignees.map((a) => a.id)).toContain(s.bob.membershipId);
    await s.manager.client
      .post(`${s.base}/issues/${task.id}/assign`, { assigneeId: s.bob.membershipId })
      .expect(200);
    const after = await workload(s, s.manager);
    expect(forPerson(after, s.ann.membershipId).remainingHours).toBe(0);
    expect(forPerson(after, s.bob.membershipId).remainingHours).toBe(16);
    // An employee has no one to reassign to.
    expect((await workload(s, s.ann)).assignees).toEqual([]);
  });
});

describe('bulk assign check', () => {
  type Week = {
    from: string;
    to: string;
    issues: number;
    addedHours: number;
    currentLabel: string;
    projectedLabel: string;
    projectedUtilization: number | null;
    projectedRemainingHours: number | null;
    availableHours: number | null;
    warn: boolean;
  };
  type BulkCheck = {
    detailed: boolean;
    alreadyTheirs: number;
    notCounted: number;
    weeks: Week[];
    overWeeks: number;
    nearWeeks: number;
    warn: boolean;
  };
  const bulkCheck = async (
    s: S,
    who: { client: typeof s.owner },
    assigneeId: string,
    issueIds: string[],
  ) =>
    (
      await who.client
        .post(`${s.base}/workload/assign-check/bulk`, { assigneeId, issueIds })
        .expect(200)
    ).body.data.check as BulkCheck;

  it('adds the chosen issues together week by week, warns, and never blocks', async () => {
    const s = await setup();
    const same: { id: string; key: string }[] = [];
    for (const n of [1, 2, 3]) {
      same.push(await issue(s, s.web.id, `Same week ${n}`, { estimateHours: 15, dueDate: '2027-03-03' }));
    }
    const later = await issue(s, s.web.id, 'Next week', { estimateHours: 10, dueDate: '2027-03-10' });
    const ids = [...same, later].map((i) => i.id);

    // Each 15 hour issue alone is 37.5% of 40 and would pass the single check. Together, in one
    // week, they are 45 of 40 hours: 112.5%, over capacity. The next week gets 10 of 40: 25%.
    const check = await bulkCheck(s, s.admin, s.ann.membershipId, ids);
    expect(check).toMatchObject({
      detailed: true,
      alreadyTheirs: 0,
      notCounted: 0,
      overWeeks: 1,
      nearWeeks: 0,
      warn: true,
    });
    expect(check.weeks).toHaveLength(2);
    expect(check.weeks[0]).toMatchObject({
      from: '2027-03-01',
      to: '2027-03-07',
      issues: 3,
      addedHours: 45,
      availableHours: 40,
      currentLabel: 'under',
      projectedLabel: 'over',
      projectedUtilization: 112.5,
      projectedRemainingHours: 45,
      warn: true,
    });
    expect(check.weeks[1]).toMatchObject({
      from: '2027-03-08',
      issues: 1,
      addedHours: 10,
      projectedLabel: 'under',
      projectedUtilization: 25,
      warn: false,
    });

    // Checking changes nothing.
    expect(await prisma.issue.count({ where: { assigneeId: s.ann.membershipId } })).toBe(0);
    // The warning is advice only: the bulk assign runs and every issue moves.
    const res = await s.admin.client
      .post(`${s.base}/issues/bulk`, {
        action: 'assignee',
        issueIds: ids,
        assigneeId: s.ann.membershipId,
      })
      .expect(200);
    expect(res.body.data.summary).toEqual({ done: 4, refused: 0, failed: 0 });
  });

  it('counts apart what adds no hours, and leaves out what is already theirs', async () => {
    const s = await setup();
    const mine = await issue(s, s.web.id, 'Already hers', {
      assigneeId: s.ann.membershipId,
      estimateHours: 10,
      dueDate: '2027-03-02',
    });
    const noEstimate = await issue(s, s.web.id, 'No estimate', { dueDate: '2027-03-03' });
    const noDate = await issue(s, s.web.id, 'No due date', { estimateHours: 5 });
    const finished = await issue(s, s.web.id, 'Finished', { estimateHours: 6, dueDate: '2027-03-04' });
    const parent = await issue(s, s.web.id, 'Parent', { estimateHours: 12, dueDate: '2027-03-03' });
    const child = await issue(s, s.web.id, 'Child', {
      parentId: parent.id,
      estimateHours: 4,
      dueDate: '2027-03-03',
    });
    const counts = await issue(s, s.web.id, 'Counts', { estimateHours: 8, dueDate: '2027-03-04' });

    await openRules(s.org.id);
    const statuses = (await s.owner.get(`${s.base}/issues/meta`).expect(200)).body.data
      .statuses as { id: string; category: string }[];
    await s.owner
      .post(`${s.base}/issues/${finished.id}/transition`, {
        statusId: statuses.find((x) => x.category === 'done')!.id,
      })
      .expect(200);

    const ids = [mine, noEstimate, noDate, finished, parent, child, counts].map((i) => i.id);
    const check = await bulkCheck(s, s.admin, s.ann.membershipId, ids);
    // Not counted: no estimate, no due date, Done, and the parent (its child carries the hours).
    expect(check).toMatchObject({ alreadyTheirs: 1, notCounted: 4, warn: false });
    // Her own 10 hours are already in the week. The child (4) and "Counts" (8) are added once:
    // 10 + 4 + 8 = 22 of 40, which is 55%.
    expect(check.weeks).toHaveLength(1);
    expect(check.weeks[0]).toMatchObject({
      issues: 2,
      addedHours: 12,
      currentLabel: 'under',
      projectedRemainingHours: 22,
      projectedUtilization: 55,
      projectedLabel: 'under',
      warn: false,
    });
  });

  it('gives only the band to someone who may not see the assignee’s hours', async () => {
    const s = await setup();
    await issue(s, s.web.id, 'Big task', {
      assigneeId: s.bob.membershipId,
      estimateHours: 38,
      dueDate: '2027-03-02',
    });
    const spare = await issue(s, s.web.id, 'One more', { estimateHours: 4, dueDate: '2027-03-03' });
    // Lena does not lead a team with Bob in it, so she sees the band for him and no numbers.
    const check = await bulkCheck(s, s.lead, s.bob.membershipId, [spare.id]);
    expect(check.detailed).toBe(false);
    expect(check.weeks[0]).toMatchObject({
      addedHours: 4,
      projectedLabel: 'over',
      projectedUtilization: null,
      availableHours: null,
      projectedRemainingHours: null,
      warn: true,
    });
  });

  it('ignores ids it cannot see, and refuses viewers, empty lists and strangers', async () => {
    const s = await setup();
    const secret = (
      await s.owner
        .post(`${s.base}/projects`, { key: 'SEC', name: 'Secret', visibility: 'private' })
        .expect(201)
    ).body.data.project;
    const hidden = await issue(s, secret.id, 'Hidden work', {
      estimateHours: 30,
      dueDate: '2027-03-03',
    });
    const unknown = '00000000-0000-4000-8000-000000000000';
    // Mia is not in SEC: the hidden issue and an unknown id add nothing and reveal nothing.
    const check = await bulkCheck(s, s.manager, s.ann.membershipId, [hidden.id, unknown]);
    expect(check).toMatchObject({ weeks: [], notCounted: 0, alreadyTheirs: 0, warn: false });

    const path = `${s.base}/workload/assign-check/bulk`;
    await s.viewer.client
      .post(path, { assigneeId: s.ann.membershipId, issueIds: [hidden.id] })
      .expect(403);
    await s.admin.client.post(path, { assigneeId: s.ann.membershipId, issueIds: [] }).expect(422);
    await s.admin.client.post(path, { assigneeId: s.ann.membershipId }).expect(422);

    const stranger = await signedInClient('stranger@example.com', 'Sam Stranger');
    await stranger.post(path, { assigneeId: s.ann.membershipId, issueIds: [hidden.id] }).expect(404);
    const theirs = await createOrg(stranger, 'Elsewhere');
    // Someone else's member id is not a member here.
    await stranger
      .post(`/organizations/${theirs.id}/workload/assign-check/bulk`, {
        assigneeId: s.ann.membershipId,
        issueIds: [hidden.id],
      })
      .expect(422);
  });
});
