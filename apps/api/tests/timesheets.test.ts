import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { annsIssue, privateProject, makeIssue, world } from './accountability-helpers';
import { resetDatabase } from './helpers';

beforeEach(resetDatabase);

type W = Awaited<ReturnType<typeof world>>;

// Monday 9 to Sunday 15 November 2026.
const WEEK = '2026-11-11';
const day = (d: string) => new Date(`${d}T00:00:00.000Z`);
const sheet = (w: W, query = '') => `${w.base}/timesheets?week=${WEEK}${query}`;

async function addLog(w: W, memberId: string, issueId: string, date: string, minutes: number, extra: object = {}) {
  return prisma.workLog.create({
    data: { organizationId: w.org.id, issueId, memberId, workDate: day(date), minutes, source: 'manual', ...extra },
  });
}

async function seeded() {
  const w = await world();
  const a = await annsIssue(w);
  const b = await annsIssue(w);
  await addLog(w, w.ann.membershipId, b.id, '2026-11-09', 45);
  await addLog(w, w.ann.membershipId, a.id, '2026-11-09', 60);
  await addLog(w, w.ann.membershipId, a.id, '2026-11-10', 30);
  // Outside the week: must not count.
  await addLog(w, w.ann.membershipId, a.id, '2026-11-16', 500);
  await addLog(w, w.ann.membershipId, a.id, '2026-11-08', 500);
  await addLog(w, w.bob.membershipId, a.id, '2026-11-09', 120);
  return { w, a, b };
}

describe('the weekly grid', () => {
  it('shows hours per day and per issue, with totals, Monday to Sunday', async () => {
    const { w, a, b } = await seeded();
    const t = (await w.ann.client.get(sheet(w)).expect(200)).body.data.timesheet;
    expect(t.from).toBe('2026-11-09');
    expect(t.to).toBe('2026-11-15');
    expect(t.days).toHaveLength(7);
    expect(t.member.name).toBe('Ann Employee');
    expect(t.isSelf).toBe(true);
    expect(t.dayTotals).toEqual([105, 30, 0, 0, 0, 0, 0]);
    expect(t.totalMinutes).toBe(135);
    // Sorted by issue key, never by hours.
    expect(t.rows.map((r: { issue: { id: string } }) => r.issue.id)).toEqual([a.id, b.id]);
    expect(t.rows[0].minutesByDay).toEqual([60, 30, 0, 0, 0, 0, 0]);
    expect(t.rows[0].totalMinutes).toBe(90);
  });

  it('defaults to the current week in the organization time zone', async () => {
    const w = await world();
    const t = (await w.ann.client.get(`${w.base}/timesheets`).expect(200)).body.data.timesheet;
    expect(t.days).toContain(t.today);
    expect(new Date(`${t.from}T00:00:00Z`).getUTCDay()).toBe(1);
  });

  it('leaves out deleted entries', async () => {
    const { w, a } = await seeded();
    await addLog(w, w.ann.membershipId, a.id, '2026-11-12', 999, { deletedAt: new Date() });
    const t = (await w.ann.client.get(sheet(w)).expect(200)).body.data.timesheet;
    expect(t.totalMinutes).toBe(135);
  });

  it('lists flagged entries of the week so the person can fix them', async () => {
    const { w, a } = await seeded();
    await addLog(w, w.ann.membershipId, a.id, '2026-11-13', 720, { needsReview: true, source: 'timer' });
    const t = (await w.ann.client.get(sheet(w)).expect(200)).body.data.timesheet;
    expect(t.needsReview).toHaveLength(1);
    expect(t.needsReview[0].minutes).toBe(720);
  });

  it('rejects a bad date', async () => {
    const w = await world();
    await w.ann.client.get(`${w.base}/timesheets?week=nope`).expect(422);
  });
});

describe('whose timesheet each role may open', () => {
  it('owner and admin: anybody', async () => {
    const { w } = await seeded();
    for (const who of [w.owner, w.admin.client]) {
      for (const person of [w.ann, w.bob, w.dan, w.manager, w.lead]) {
        const res = await who.get(sheet(w, `&memberId=${person.membershipId}`)).expect(200);
        expect(res.body.data.timesheet.member.id).toBe(person.membershipId);
      }
    }
  });

  it('manager: people in projects they belong to, not others', async () => {
    const { w } = await seeded();
    const own = await w.manager.client.get(sheet(w, `&memberId=${w.ann.membershipId}`)).expect(200);
    expect(own.body.data.timesheet.totalMinutes).toBe(135);
    await w.manager.client.get(sheet(w, `&memberId=${w.bob.membershipId}`)).expect(200);
    await w.manager.client.get(sheet(w, `&memberId=${w.dan.membershipId}`)).expect(404);
    await w.manager.client.get(sheet(w, `&memberId=${w.lead.membershipId}`)).expect(404);
    await w.manager.client.get(sheet(w)).expect(200);
  });

  it('team lead: people in their team, not others', async () => {
    const { w } = await seeded();
    await w.lead.client.get(sheet(w, `&memberId=${w.ann.membershipId}`)).expect(200);
    await w.lead.client.get(sheet(w, `&memberId=${w.bob.membershipId}`)).expect(404);
    await w.lead.client.get(sheet(w, `&memberId=${w.manager.membershipId}`)).expect(404);
  });

  it('employee: only their own', async () => {
    const { w } = await seeded();
    await w.ann.client.get(sheet(w, `&memberId=${w.ann.membershipId}`)).expect(200);
    await w.ann.client.get(sheet(w, `&memberId=${w.bob.membershipId}`)).expect(404);
    const mine = (await w.bob.client.get(sheet(w)).expect(200)).body.data.timesheet;
    expect(mine.totalMinutes).toBe(120);
    expect(mine.people).toHaveLength(1);
  });

  it('viewer: no timesheets at all; unknown member ids answer like a missing person', async () => {
    const { w } = await seeded();
    await w.viewer.client.get(sheet(w)).expect(403);
    await w.owner.get(sheet(w, '&memberId=6f1c2a3e-0000-4000-8000-000000000001')).expect(404);
    const other = await prisma.organizationMember.findFirstOrThrow({ where: { organizationId: w.otherOrg.id } });
    await w.owner.get(sheet(w, `&memberId=${other.id}`)).expect(404);
  });

  it('lists the people a viewer of the page may open alphabetically, with no figures about them', async () => {
    const { w } = await seeded();
    const t = (await w.owner.get(sheet(w)).expect(200)).body.data.timesheet;
    const names = t.people.map((p: { name: string }) => p.name);
    expect(names).toEqual([...names].sort((x, y) => x.localeCompare(y)));
    for (const p of t.people) expect(Object.keys(p).sort()).toEqual(['id', 'name']);
    const text = JSON.stringify(t).toLowerCase();
    for (const word of ['rank', 'average', 'leaderboard', 'score', 'compare']) expect(text).not.toContain(word);
  });
});

describe('private projects', () => {
  it('shows a person their own hidden time as one row without the issue, and omits it for others', async () => {
    const w = await world();
    const secret = await privateProject(w);
    const hidden = await makeIssue(w, secret.id, { assigneeId: w.ann.membershipId });
    const open = await annsIssue(w);
    await addLog(w, w.ann.membershipId, hidden.id, '2026-11-09', 100);
    await addLog(w, w.ann.membershipId, open.id, '2026-11-09', 20);

    // Ann is in the private project, so she sees both. Remove her to see what a hidden issue looks like.
    const before = (await w.ann.client.get(sheet(w)).expect(200)).body.data.timesheet;
    expect(before.totalMinutes).toBe(120);
    expect(before.rows.every((r: { issue: unknown }) => r.issue !== null)).toBe(true);

    await prisma.projectMember.deleteMany({ where: { projectId: secret.id, memberId: w.ann.membershipId } });
    const own = (await w.ann.client.get(sheet(w)).expect(200)).body.data.timesheet;
    expect(own.totalMinutes).toBe(120);
    const anon = own.rows.filter((r: { issue: unknown }) => r.issue === null);
    expect(anon).toHaveLength(1);
    expect(JSON.stringify(own)).not.toContain('Secret');

    const viaManager = (await w.manager.client.get(sheet(w, `&memberId=${w.ann.membershipId}`)).expect(200)).body
      .data.timesheet;
    expect(viaManager.totalMinutes).toBe(20);
    expect(viaManager.partialView).toBe(true);
    expect(JSON.stringify(viaManager)).not.toContain(secret.key);

    const viaAdmin = (await w.admin.client.get(sheet(w, `&memberId=${w.ann.membershipId}`)).expect(200)).body.data
      .timesheet;
    expect(viaAdmin.totalMinutes).toBe(120);
    expect(viaAdmin.partialView).toBe(false);
  });
});
