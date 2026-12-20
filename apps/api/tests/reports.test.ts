import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { todayIn } from '@work/shared';
import { createApp } from '../src/app';
import { prisma } from '../src/lib/prisma';
import { reportMetrics } from '../src/modules/reports/reports.sql';
import {
  activityActions,
  client,
  PASSWORD,
  resetDatabase,
  resetKeepingUsers,
} from './helpers';
import {
  makeIssue,
  privateProject,
  statusIds,
  world,
  type Client,
  type World,
} from './accountability-helpers';

beforeAll(resetDatabase);
beforeEach(resetKeepingUsers);

/**
 * The workspace runs in Asia/Kolkata (UTC+05:30). Weeks run Monday to Sunday in that zone:
 * 2027-03-01 is a Monday. Every date below is written in UTC and means what the comment says in IST.
 */
const FROM = '2027-03-01';
const TO = '2027-03-14';
const RANGE = `from=${FROM}&to=${TO}&groupBy=week`;
const at = (iso: string) => new Date(iso);
const day = (offset: number, tz = 'Asia/Kolkata') => {
  const base = new Date(`${todayIn(tz)}T00:00:00.000Z`);
  base.setUTCDate(base.getUTCDate() + offset);
  return base;
};
const iso = (d: Date) => d.toISOString().slice(0, 10);

async function setup() {
  const w = await world();
  await prisma.organization.update({ where: { id: w.org.id }, data: { timezone: 'Asia/Kolkata' } });
  w.org.timezone = 'Asia/Kolkata';
  return w;
}

const url = (w: World, rest: string) => `${w.base}/reports${rest}`;

/** A CSV reader, so the tests see what a spreadsheet would. */
function parseCsv(text: string): string[][] {
  const body = text.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < body.length; i++) {
    const c = body[i]!;
    if (quoted) {
      if (c === '"' && body[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(cell);
      cell = '';
    } else if (c === '\r' && body[i + 1] === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      i++;
    } else cell += c;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

type Seeded = Awaited<ReturnType<typeof seed>>;

/**
 * The hand-built data set of the WEB project, with known answers (see each test).
 *  A..G: completed. Started and completed (IST in brackets):
 *   A 1 day   start Mon 03-01 10:00, done Tue 03-02 10:00        week 1
 *   B 2 days  done Wed 03-03        C 3 days  done Thu 03-04     week 1
 *   D 4 days  done Fri 03-05        E 5 days  done Sun 03-07 10:00  week 1
 *   F 6 days  start 03-02, done Mon 03-08 10:00                  week 2
 *   G 0.75 d  start Sun 03-07 06:30 IST, done Mon 03-08 00:30 IST  week 2 (week 1 in UTC!)
 *  H, I, J, K, L, M: open. H (created in week 2) has a due date 3 days ago, I 5 days ago, J 1 day ago,
 *  K, L, M are due in 5 days: 3 of the 6 open issues with a due date are overdue.
 */
async function seed(w: World) {
  const ids = await statusIds(w);
  const make = async (title: string, extra: object = {}) => makeIssue(w, w.web.id, { title, ...extra });
  const A = await make('A');
  const B = await make('B');
  const C = await make('C');
  const D = await make('D');
  const E = await make('E');
  const F = await make('F');
  const G = await make('G');
  const H = await make('H');
  const I = await make('I');
  const J = await make('J');
  const K = await make('K');
  const L = await make('L');
  const M = await make('M');
  const done = [A, B, C, D, E, F, G];
  const open = [H, I, J, K, L, M];

  const times: Record<string, [string, string]> = {
    A: ['2027-03-01T04:30:00Z', '2027-03-02T04:30:00Z'],
    B: ['2027-03-01T04:30:00Z', '2027-03-03T04:30:00Z'],
    C: ['2027-03-01T04:30:00Z', '2027-03-04T04:30:00Z'],
    D: ['2027-03-01T04:30:00Z', '2027-03-05T04:30:00Z'],
    E: ['2027-03-02T04:30:00Z', '2027-03-07T04:30:00Z'],
    F: ['2027-03-02T04:30:00Z', '2027-03-08T04:30:00Z'],
    G: ['2027-03-07T01:00:00Z', '2027-03-07T19:00:00Z'],
  };
  const titles = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
  for (const [i, issue] of done.entries()) {
    const [start, end] = times[titles[i]!]!;
    const assignee = titles[i] === 'F' || titles[i] === 'G' ? w.bob : w.ann;
    await prisma.issue.update({
      where: { id: issue.id },
      data: {
        statusId: ids.done,
        createdAt: at(titles[i] === 'G' ? '2027-03-07T00:00:00Z' : '2027-03-01T03:00:00Z'),
        assigneeId: assignee.membershipId,
        estimateHours: i < 5 ? 2 : null,
      },
    });
    await prisma.issueStatusHistory.createMany({
      data: [
        { organizationId: w.org.id, issueId: issue.id, toStatusId: ids.in_progress, createdAt: at(start) },
        { organizationId: w.org.id, issueId: issue.id, toStatusId: ids.done, createdAt: at(end) },
      ],
    });
  }
  const dues = [-3, -5, -1, 5, 5, 5];
  for (const [i, issue] of open.entries()) {
    await prisma.issue.update({
      where: { id: issue.id },
      data: {
        createdAt: at(i === 0 ? '2027-03-09T05:00:00Z' : '2027-02-01T00:00:00Z'),
        dueDate: day(dues[i]!),
      },
    });
  }

  // Reviews, all asked by Ann: A 6h approved; B 12h changes asked, asked again, 24h approved;
  // C 2h approved; D 1h approved. Five decisions, one asked for changes.
  const review = (issueId: string, decision: 'requested' | 'approved' | 'changes_requested', when: string) =>
    ({ organizationId: w.org.id, issueId, decision, requestedById: decision === 'requested' ? w.ann.userId : null, createdAt: at(when) }) as const;
  await prisma.review.createMany({
    data: [
      review(A.id, 'requested', '2027-03-02T04:30:00Z'),
      review(A.id, 'approved', '2027-03-02T10:30:00Z'),
      review(B.id, 'requested', '2027-03-03T04:30:00Z'),
      review(B.id, 'changes_requested', '2027-03-03T16:30:00Z'),
      review(B.id, 'requested', '2027-03-04T04:30:00Z'),
      review(B.id, 'approved', '2027-03-05T04:30:00Z'),
      review(C.id, 'requested', '2027-03-04T04:30:00Z'),
      review(C.id, 'approved', '2027-03-04T06:30:00Z'),
      review(D.id, 'requested', '2027-03-05T04:30:00Z'),
      review(D.id, 'approved', '2027-03-05T05:30:00Z'),
    ],
  });

  // Blockers raised by Ann on A..E and resolved after 1, 2, 3, 4 and 10 days. Two open ones on H
  // (raised by Bob) that are 10 and 2 days old.
  const resolvedAfter = [1, 2, 3, 4, 10];
  for (const [i, issue] of [A, B, C, D, E].entries()) {
    const raised = at('2027-03-01T04:30:00Z');
    await prisma.blocker.create({
      data: {
        organizationId: w.org.id,
        issueId: issue.id,
        reason: 'Waiting',
        raisedById: w.ann.membershipId,
        raisedAt: raised,
        resolvedAt: new Date(raised.getTime() + resolvedAfter[i]! * 86_400_000),
      },
    });
  }
  const ago = (days: number) => new Date(Date.now() - days * 86_400_000);
  await prisma.blocker.createMany({
    data: [10, 2].map((d) => ({ organizationId: w.org.id, issueId: H.id, reason: 'Stuck', raisedById: w.bob.membershipId, raisedAt: ago(d) })),
  });

  // Time: Ann logged 3, 3, 2, 3, 3 hours on A..E (14h against 10h estimated) and 1h on F (no estimate).
  const logs: [string, number, string][] = [
    [A.id, 180, '2027-03-02'], [B.id, 180, '2027-03-02'], [C.id, 120, '2027-03-02'],
    [D.id, 180, '2027-03-02'], [E.id, 180, '2027-03-02'], [F.id, 60, '2027-03-08'],
  ];
  await prisma.workLog.createMany({
    data: logs.map(([issueId, minutes, d]) => ({ organizationId: w.org.id, issueId, memberId: w.ann.membershipId, minutes, workDate: new Date(`${d}T00:00:00Z`) })),
  });
  return { A, B, C, D, E, F, G, H, I, J, K, L, M, ids };
}

const report = async (w: World, who: Client, path: string, query = RANGE) => (await who.get(url(w, `${path}?${query}`)).expect(200)).body.data.report;
const keyOf = (r: { series: { key: string }[] }) => r.series.map((p) => p.key);

describe('project report: each measure against a known data set', () => {
  it('counts throughput, scope change and the burn-up per week in the organization time zone', async () => {
    const w = await setup();
    await seed(w);
    const r = await report(w, w.manager.client, `/projects/${w.web.id}`);
    const f = r.flow;
    expect(r.range.timezone).toBe('Asia/Kolkata');
    expect(keyOf(f)).toEqual(['2027-03-01', '2027-03-08']);
    // Week 1: A..E completed, 7 created (A..G; G is created Sunday 05:30 IST) and 5 done.
    // Week 2: F and G (G is done Monday 00:30 IST, which is still Sunday in UTC), H created.
    expect(f.series.map((p: { created: number }) => p.created)).toEqual([7, 1]);
    expect(f.series.map((p: { completed: number }) => p.completed)).toEqual([5, 2]);
    expect(f.series.map((p: { scopeChange: number }) => p.scopeChange)).toEqual([2, -1]);
    // Five older open issues were created in February, before the range.
    expect(f.series.map((p: { cumulativeCreated: number }) => p.cumulativeCreated)).toEqual([12, 13]);
    expect(f.series.map((p: { cumulativeCompleted: number }) => p.cumulativeCompleted)).toEqual([5, 7]);
    expect(f.totals).toEqual({ created: 8, completed: 7 });
  });

  it('works out cycle time with the median and the 85th percentile, and hides small groups', async () => {
    const w = await setup();
    await seed(w);
    const f = (await report(w, w.manager.client, `/projects/${w.web.id}`)).flow;
    // 0.75, 1, 2, 3, 4, 5, 6 days: median is the 4th value, the 85th percentile the 6th.
    expect(f.cycleTime).toMatchObject({ count: 7, median: 3, p85: 5, mean: 3.11, suppressed: false });
    // Week 1 holds 1..5 days (five issues): shown. Week 2 holds two: the count only.
    expect(f.series[0].cycleTimeDays).toMatchObject({ count: 5, median: 3, p85: 5, mean: 3, suppressed: false });
    expect(f.series[1].cycleTimeDays).toEqual({ count: 2, mean: null, median: null, p85: null, suppressed: true });
    expect(f.cycleTimeMissing).toBe(0);
  });

  it('measures review turnaround and how often changes were asked for', async () => {
    const w = await setup();
    await seed(w);
    const f = (await report(w, w.manager.client, `/projects/${w.web.id}`)).flow;
    // 6, 12, 24, 2 and 1 hours.
    expect(f.review.turnaroundHours).toMatchObject({ count: 5, median: 6, p85: 24, mean: 9, suppressed: false });
    expect(f.review.decisions).toBe(5);
    expect(f.review.changesRequested).toBe(1);
    expect(f.review.changesRequestedRate).toMatchObject({ part: 1, whole: 5, percent: 20 });
  });

  it('measures blocker resolution time and open blockers by age', async () => {
    const w = await setup();
    await seed(w);
    const f = (await report(w, w.manager.client, `/projects/${w.web.id}`)).flow;
    // 1, 2, 3, 4 and 10 days.
    expect(f.blockers.resolved).toBe(5);
    expect(f.blockers.resolutionDays).toMatchObject({ count: 5, mean: 4, median: 3, p85: 10 });
    expect(f.blockers.open).toBe(2);
    const byAge = Object.fromEntries(f.blockers.openByAge.map((b: { label: string; count: number }) => [b.label, b.count]));
    expect(byAge).toEqual({
      'Under 1 day': 0,
      '1 to 3 days': 1,
      '4 to 7 days': 0,
      '8 to 14 days': 1,
      '15 days or more': 0,
    });
  });

  it('counts overdue issues in the organization time zone and lists them without names', async () => {
    const w = await setup();
    await seed(w);
    const f = (await report(w, w.manager.client, `/projects/${w.web.id}`)).flow;
    expect(f.overdue.count).toBe(3);
    expect(f.overdue.openWithDueDate).toBe(6);
    expect(f.overdue.rate).toMatchObject({ part: 3, whole: 6, percent: 50, suppressed: false });
    expect(f.overdue.issues.map((i: { daysOverdue: number }) => i.daysOverdue)).toEqual([5, 3, 1]);
    expect(Object.keys(f.overdue.issues[0]).sort()).toEqual(['daysOverdue', 'dueDate', 'key', 'project', 'title']);
  });

  it('puts the estimate next to the logged time', async () => {
    const w = await setup();
    await seed(w);
    const e = (await report(w, w.manager.client, `/projects/${w.web.id}`)).flow.estimate;
    // A..E: 5 issues, 10h estimated, 14h logged. F and G had no estimate; F has 1h logged.
    expect(e).toMatchObject({ issues: 5, estimatedHours: 10, loggedHours: 14, ratioPercent: 140 });
    expect(e.withoutEstimate).toEqual({ issues: 2, loggedHours: 1 });
    expect(e.series[0]).toMatchObject({ issues: 5, estimatedHours: 10, loggedHours: 14, ratioPercent: 140 });
    expect(e.series[1].ratioPercent).toBe(null);
  });
});

describe('organization report', () => {
  it('summarises open work and lists projects alphabetically, never people', async () => {
    const w = await setup();
    await seed(w);
    const r = await report(w, w.manager.client, '/organization');
    expect(r.open.count).toBe(6);
    expect(r.open.overdue).toMatchObject({ part: 3, whole: 6, percent: 50 });
    expect(r.open.blocked).toBe(1);
    expect(r.open.inReview).toBe(0);
    expect(r.open.averageAgeDays.count).toBe(6);
    expect(r.statuses.find((s: { category: string }) => s.category === 'done').count).toBe(7);
    expect(r.projects).toHaveLength(1);
    expect(r.projects[0]).toMatchObject({ key: 'WEB', created: 8, completed: 7, open: 6, blocked: 1 });
    expect(r.projects[0].withOwner).toMatchObject({ part: 0, whole: 6 });
  });

  it('is for owners, admins and managers only', async () => {
    const w = await setup();
    for (const who of [w.owner, w.admin.client, w.manager.client]) await who.get(url(w, `/organization?${RANGE}`)).expect(200);
    for (const who of [w.lead.client, w.ann.client, w.viewer.client]) await who.get(url(w, `/organization?${RANGE}`)).expect(403);
  });
});

describe('team report: capacity against planned work per day', () => {
  it('compares hours available with hours planned, a day at a time, for the team as a whole', async () => {
    const w = await setup();
    const extra = [];
    for (const n of ['e1', 'e2', 'e3']) {
      const m = await (await import('./helpers')).addMember(w.owner, w.org.id, `${n}@example.com`, 'employee', n);
      await w.owner.post(`${w.base}/teams/${w.team.id}/members`, { memberId: m.membershipId }).expect(201);
      extra.push(m);
    }
    // Lena (lead) and Ann and three more: five people with 40 hours, Monday to Friday.
    for (const m of [w.lead, w.ann, ...extra]) {
      await prisma.employeeCapacity.create({
        data: { organizationId: w.org.id, memberId: m.membershipId, hoursPerWeek: 40, effectiveFrom: new Date('2027-01-01T00:00:00Z'), workingDays: 31 },
      });
    }
    // Ann has two open issues due Wednesday 03-03: 8h and 4h. A parent with an open child does not count twice.
    const a = await makeIssue(w, w.web.id, { title: 'Plan 1' });
    const b = await makeIssue(w, w.web.id, { title: 'Plan 2' });
    const c = await makeIssue(w, w.web.id, { title: 'No estimate' });
    for (const [issue, hours] of [[a, 8], [b, 4], [c, null]] as const) {
      await prisma.issue.update({
        where: { id: issue.id },
        data: { assigneeId: w.ann.membershipId, dueDate: new Date('2027-03-03T00:00:00Z'), estimateHours: hours },
      });
    }
    const r = await report(w, w.lead.client, `/teams/${w.team.id}`, 'from=2027-03-01&to=2027-03-07');
    const by = Object.fromEntries(r.capacity.days.map((d: { date: string }) => [d.date, d]));
    expect(r.capacity.people).toBe(5);
    expect(r.capacity.suppressed).toBe(false);
    expect(by['2027-03-01']).toMatchObject({ availableHours: 40, plannedHours: 0 });
    expect(by['2027-03-03']).toMatchObject({ availableHours: 40, plannedHours: 12, plannedIssues: 2, utilization: 30, label: 'under' });
    expect(by['2027-03-06']).toMatchObject({ availableHours: 0, plannedHours: 0, utilization: null });
    expect(r.capacity.unestimatedDue).toBe(1);
    expect(r.capacity.totals).toMatchObject({ availableHours: 200, plannedHours: 12 });
    // No person appears: the day rows hold hours and counts only.
    expect(Object.keys(r.capacity.days[0]).sort()).toEqual(['availableHours', 'date', 'label', 'plannedHours', 'plannedIssues', 'utilization']);
  });

  it('hides the ratio for a team of fewer than five', async () => {
    const w = await setup();
    await prisma.employeeCapacity.create({
      data: { organizationId: w.org.id, memberId: w.ann.membershipId, hoursPerWeek: 40, effectiveFrom: new Date('2027-01-01T00:00:00Z'), workingDays: 31 },
    });
    const r = await report(w, w.owner, `/teams/${w.team.id}`, 'from=2027-03-01&to=2027-03-02');
    expect(r.capacity.suppressed).toBe(true);
    expect(r.capacity.days[0]).toMatchObject({ availableHours: 8, utilization: null });
  });

  it('lets a team lead open only their own team', async () => {
    const w = await setup();
    const other = (await w.owner.post(`${w.base}/teams`, { name: 'Beta' }).expect(201)).body.data.team as { id: string };
    await w.lead.client.get(url(w, `/teams/${w.team.id}?${RANGE}`)).expect(200);
    await w.lead.client.get(url(w, `/teams/${other.id}?${RANGE}`)).expect(403);
    await w.manager.client.get(url(w, `/teams/${other.id}?${RANGE}`)).expect(200);
    await w.ann.client.get(url(w, `/teams/${w.team.id}?${RANGE}`)).expect(403);
    await w.owner.get(url(w, `/teams/${w.otherOrg.id}?${RANGE}`)).expect(404);
  });
});

describe('my report: only the caller', () => {
  it('shows Ann her own numbers and Bob his, and nobody anyone else', async () => {
    const w = await setup();
    await seed(w);
    const ann = await report(w, w.ann.client, '/mine');
    expect(ann.completed.total).toBe(5);
    expect(ann.completed.series.map((p: { count: number }) => p.count)).toEqual([5, 0]);
    expect(ann.timeLogged.totalHours).toBe(15);
    expect(ann.timeLogged.series.map((p: { hours: number }) => p.hours)).toEqual([14, 1]);
    expect(ann.reviewRequests).toMatchObject({ requested: 5, answered: 5, changesRequested: 1, pending: 0 });
    expect(ann.reviewRequests.turnaroundHours).toMatchObject({ count: 5, median: 6, mean: 9 });
    expect(ann.blockersRaised).toMatchObject({ raised: 5, resolved: 5, open: 0 });
    const bob = await report(w, w.bob.client, '/mine');
    expect(bob.completed.total).toBe(2);
    expect(bob.timeLogged.totalHours).toBe(0);
    expect(bob.reviewRequests.requested).toBe(0);
    expect(bob.blockersRaised.open).toBe(2);
  });

  it('refuses a manager, an admin and the owner who ask for somebody else', async () => {
    const w = await setup();
    for (const who of [w.manager.client, w.admin.client, w.owner]) {
      await who.get(url(w, `/mine?${RANGE}&memberId=${w.ann.membershipId}`)).expect(403);
      await who.get(url(w, `/mine?${RANGE}&memberId=${w.otherOrg.id}`)).expect(403);
    }
    // Their own id is fine, and there is no route that takes a person.
    await w.ann.client.get(url(w, `/mine?${RANGE}&memberId=${w.ann.membershipId}`)).expect(200);
    await w.manager.client.get(url(w, `/members/${w.ann.membershipId}`)).expect(404);
    await w.manager.client.get(url(w, `/mine/${w.ann.membershipId}`)).expect(404);
    await w.manager.client.get(url(w, `/organization?${RANGE}&assignee=${w.ann.membershipId}`)).expect(422);
  });

  it('is open to every role, a viewer included', async () => {
    const w = await setup();
    for (const who of [w.owner, w.admin.client, w.manager.client, w.lead.client, w.ann.client, w.viewer.client]) {
      await who.get(url(w, `/mine?${RANGE}`)).expect(200);
    }
  });
});

describe('the no-ranking rule', () => {
  it('puts no other person in any report or file', async () => {
    const w = await setup();
    await seed(w);
    const people = [w.ann, w.bob, w.manager, w.admin, w.lead, w.dan, w.viewer];
    const needles = (except: { membershipId: string }) =>
      people
        .filter((p) => p.membershipId !== except.membershipId)
        .flatMap((p) => [p.membershipId, p.userId])
        .concat(['Ann Employee', 'Bob Employee', 'Dan Employee', 'Mia Manager', 'Lena Lead', 'Adam Admin', 'Vera Viewer', 'ann@example.com', 'bob@example.com']);
    const asks: [Client, string, { membershipId: string }][] = [
      [w.manager.client, `/organization?${RANGE}`, w.manager],
      [w.manager.client, `/projects/${w.web.id}?${RANGE}`, w.manager],
      [w.manager.client, `/teams/${w.team.id}?${RANGE}`, w.manager],
      [w.ann.client, `/mine?${RANGE}`, w.ann],
      [w.manager.client, `/scopes`, w.manager],
    ];
    for (const [who, path, me] of asks) {
      const res = await who.get(url(w, path)).expect(200);
      const text = JSON.stringify(res.body);
      for (const needle of needles(me)) expect(text, `${path} leaked ${needle}`).not.toContain(needle);
      if (path !== '/scopes') {
        const csv = await who.get(url(w, path.replace('?', '/export?').replace('/scopes/export', '/scopes'))).expect(200);
        for (const needle of needles(me)) expect(csv.text, `${path} csv leaked ${needle}`).not.toContain(needle);
      }
    }
  });

  it('has no list sorted by a figure: projects are by key, series by time', async () => {
    const w = await setup();
    for (const key of ['ZED', 'ABC', 'MID']) {
      const p = (await w.owner.post(`${w.base}/projects`, { key, name: key }).expect(201)).body.data.project as { id: string };
      await makeIssue(w, p.id, { title: `${key} work` });
    }
    const r = await report(w, w.owner, '/organization');
    expect(r.projects.map((p: { key: string }) => p.key)).toEqual(['ABC', 'MID', 'ZED']);
    expect(keyOf(r)).toEqual([...keyOf(r)].sort());
  });

  it('refuses a filter on a person in the organization, project and team reports', async () => {
    const w = await setup();
    const filter = JSON.stringify({ type: 'group', op: 'and', children: [{ type: 'condition', field: 'assignee', operator: 'is_any_of', value: [w.ann.membershipId] }] });
    const q = `${RANGE}&filter=${encodeURIComponent(filter)}`;
    for (const path of ['/organization', `/projects/${w.web.id}`, `/teams/${w.team.id}`]) {
      const res = await w.manager.client.get(url(w, `${path}?${q}`)).expect(422);
      expect(res.body.error.code).toBe('REPORT_FILTER_PERSON');
    }
  });
});

describe('dates, ranges and filters', () => {
  it('refuses a range over 366 days and a start after the end, and accepts exactly 366', async () => {
    const w = await setup();
    for (const path of ['/organization', `/projects/${w.web.id}`, '/mine']) {
      await w.owner.get(url(w, `${path}?from=2026-01-01&to=2027-01-02`)).expect(422);
      await w.owner.get(url(w, `${path}?from=2027-02-01&to=2027-01-01`)).expect(422);
      await w.owner.get(url(w, `${path}?from=2026-01-01&to=2027-01-01`)).expect(200);
    }
    await w.owner.get(url(w, `/organization?from=2027-01-01`)).expect(200);
  });

  it('answers an empty range with zeros, not errors', async () => {
    const w = await setup();
    const r = await report(w, w.manager.client, `/projects/${w.web.id}`, 'from=2030-01-01&to=2030-01-31&groupBy=month');
    expect(keyOf(r.flow)).toEqual(['2030-01']);
    expect(r.flow.series[0]).toMatchObject({ created: 0, completed: 0 });
    expect(r.flow.cycleTime).toEqual({ count: 0, mean: null, median: null, p85: null, suppressed: false });
    expect(r.flow.overdue.rate.percent).toBe(null);
  });

  it('groups by month in the organization time zone', async () => {
    const w = await setup();
    const a = await makeIssue(w, w.web.id, { title: 'Month edge' });
    // 2027-02-28 19:00 UTC is 2027-03-01 00:30 in Kolkata: March, not February.
    await prisma.issue.update({ where: { id: a.id }, data: { createdAt: at('2027-02-28T19:00:00Z') } });
    const b = await makeIssue(w, w.web.id, { title: 'Month edge 2' });
    await prisma.issue.update({ where: { id: b.id }, data: { createdAt: at('2027-02-28T18:00:00Z') } });
    const r = await report(w, w.manager.client, `/projects/${w.web.id}`, 'from=2027-02-01&to=2027-03-31&groupBy=month');
    expect(r.flow.series.map((p: { key: string; created: number }) => [p.key, p.created])).toEqual([['2027-02', 1], ['2027-03', 1]]);
  });

  it('narrows a report with the 11A filter, and answers 422 to an invalid one', async () => {
    const w = await setup();
    await makeIssue(w, w.web.id, { title: 'Urgent one', priority: 'urgent' });
    await makeIssue(w, w.web.id, { title: 'Normal one' });
    const today = todayIn('Asia/Kolkata');
    const q = (filter: unknown) => `from=${today}&to=${today}&filter=${encodeURIComponent(typeof filter === 'string' ? filter : JSON.stringify(filter))}`;
    const all = await report(w, w.manager.client, `/projects/${w.web.id}`, q(''));
    expect(all.flow.totals.created).toBe(2);
    const narrow = await report(w, w.manager.client, `/projects/${w.web.id}`, q({ type: 'group', op: 'and', children: [{ type: 'condition', field: 'priority', operator: 'is_any_of', value: ['urgent'] }] }));
    expect(narrow.flow.totals.created).toBe(1);
    expect(narrow.filtered).toBe(true);
    for (const bad of ['not json', { type: 'group', op: 'and', children: [{ type: 'condition', field: 'nope', operator: 'is', value: 1 }] }]) {
      const res = await w.manager.client.get(url(w, `/projects/${w.web.id}?${q(bad)}`)).expect(422);
      expect(res.body.error.code).toBe('INVALID_FILTER');
    }
  });
});

describe('visibility', () => {
  it('keeps a private project out of every total, series, age and list for people who cannot open it', async () => {
    const w = await setup();
    await seed(w);
    const secret = await privateProject(w, 'SEC');
    for (let i = 0; i < 6; i++) {
      const s = await makeIssue(w, secret.id, { title: `Secret ${i}` });
      await prisma.issue.update({ where: { id: s.id }, data: { dueDate: day(-2), createdAt: at('2027-03-02T05:00:00Z') } });
    }
    const asManager = await report(w, w.manager.client, '/organization');
    const asOwner = await report(w, w.owner, '/organization');
    expect(asManager.projects.map((p: { key: string }) => p.key)).toEqual(['WEB']);
    expect(asOwner.projects.map((p: { key: string }) => p.key)).toEqual(['SEC', 'WEB']);
    expect(asManager.open.count).toBe(6);
    expect(asOwner.open.count).toBe(12);
    expect(asManager.totals.created).toBe(8);
    expect(asOwner.totals.created).toBe(14);
    expect(asManager.open.overdue.whole).toBe(6);
    expect(asOwner.open.overdue.whole).toBe(12);
    expect(JSON.stringify(asManager)).not.toContain('SEC');
    expect(asManager.partialView).toBe(true);
    expect(asOwner.partialView).toBe(false);
    // A private project is not found, not forbidden.
    await w.manager.client.get(url(w, `/projects/${secret.id}?${RANGE}`)).expect(404);
    await w.viewer.client.get(url(w, `/projects/${secret.id}?${RANGE}`)).expect(404);
    await w.manager.client.get(url(w, `/organization?${RANGE}&projectId=${secret.id}`)).expect(404);
    // The member sees it in the project report and in her own report.
    await w.ann.client.get(url(w, `/projects/${secret.id}?${RANGE}`)).expect(200);
    const scopesManager = (await w.manager.client.get(url(w, '/scopes')).expect(200)).body.data.scopes;
    expect(scopesManager.projects.map((p: { key: string }) => p.key)).toEqual(['WEB']);
  });

  it('lets a viewer open only what they could already list', async () => {
    const w = await setup();
    await makeIssue(w, w.web.id, { title: 'Public work' });
    const secret = await privateProject(w, 'SEC');
    await makeIssue(w, secret.id, { title: 'Hidden work' });
    const today = todayIn('Asia/Kolkata');
    const q = `from=${today}&to=${today}`;
    // The viewer reads the public project, and sees one issue in it.
    expect((await report(w, w.viewer.client, `/projects/${w.web.id}`, q)).flow.totals.created).toBe(1);
    // The private project does not exist for them; the owner sees its issue.
    await w.viewer.client.get(url(w, `/projects/${secret.id}?${q}`)).expect(404);
    expect((await report(w, w.owner, `/projects/${secret.id}`, q)).flow.totals.created).toBe(1);
    // Dan is in no project, so his own report is empty.
    const dan = await report(w, w.dan.client, '/mine', q);
    expect(dan.completed.total).toBe(0);
    await w.viewer.client.get(url(w, `/organization?${q}`)).expect(403);
  });

  it('follows the issue list for trashed, merged-away and archived work', async () => {
    const w = await setup();
    const keep = await makeIssue(w, w.web.id, { title: 'Keep' });
    const trashed = await makeIssue(w, w.web.id, { title: 'Trashed' });
    const merged = await makeIssue(w, w.web.id, { title: 'Merged' });
    await prisma.issue.update({ where: { id: trashed.id }, data: { deletedAt: new Date() } });
    await prisma.issue.update({ where: { id: merged.id }, data: { mergedIntoId: keep.id, mergedAt: new Date() } });
    const old = (await w.owner.post(`${w.base}/projects`, { key: 'OLD', name: 'Old' }).expect(201)).body.data.project as { id: string };
    await makeIssue(w, old.id, { title: 'In an archived project' });
    await prisma.project.update({ where: { id: old.id }, data: { archivedAt: new Date() } });
    const today = todayIn('Asia/Kolkata');
    const q = `from=${today}&to=${today}`;
    const org = await report(w, w.owner, '/organization', q);
    expect(org.totals.created).toBe(1);
    expect(org.projects.map((p: { key: string }) => p.key)).toEqual(['WEB']);
    // An archived project can still be reported on by its id, like its issue list.
    const archived = await report(w, w.owner, `/projects/${old.id}`, q);
    expect(archived.project.archived).toBe(true);
    expect(archived.flow.totals.created).toBe(1);
  });
});

describe('another organization', () => {
  it('can read none of it, on any endpoint', async () => {
    const w = await setup();
    await seed(w);
    const paths = [
      `/scopes`,
      `/organization?${RANGE}`,
      `/organization/export?${RANGE}`,
      `/projects/${w.web.id}?${RANGE}`,
      `/projects/${w.web.id}/export?${RANGE}`,
      `/teams/${w.team.id}?${RANGE}`,
      `/teams/${w.team.id}/export?${RANGE}`,
      `/mine?${RANGE}`,
      `/mine/export?${RANGE}`,
    ];
    for (const p of paths) await w.other.get(url(w, p)).expect(404);
    // Our ids in their workspace find nothing either.
    const theirBase = `/organizations/${w.otherOrg.id}/reports`;
    await w.other.get(`${theirBase}/projects/${w.web.id}?${RANGE}`).expect(404);
    await w.other.get(`${theirBase}/teams/${w.team.id}?${RANGE}`).expect(404);
    await w.other.get(`${theirBase}/organization?${RANGE}&projectId=${w.web.id}`).expect(404);
    const theirs = (await w.other.get(`${theirBase}/organization?${RANGE}`).expect(200)).body.data.report;
    expect(theirs.projects).toEqual([]);
    expect(theirs.totals).toEqual({ created: 0, completed: 0 });
  });
});

describe('CSV export', () => {
  it('is formula safe and holds no person', async () => {
    const w = await setup();
    const evil = await makeIssue(w, w.web.id, { title: '=HYPERLINK("http://evil","click")' });
    await prisma.issue.update({ where: { id: evil.id }, data: { dueDate: day(-2) } });
    const res = await w.manager.client.get(url(w, `/projects/${w.web.id}/export?${RANGE}`)).expect(200);
    expect(res.headers['content-type']).toContain('text/csv');
    expect(res.headers['content-disposition']).toContain('attachment');
    expect(res.headers['cache-control']).toBe('no-store');
    const rows = parseCsv(res.text);
    expect(rows[0]).toEqual(['Section', 'Period', 'Measure', 'Value', 'Count', 'Note']);
    expect(rows.every((r) => r.length === 6)).toBe(true);
    const cell = rows.find((r) => r[0] === 'Overdue issues')![2]!;
    expect(cell).toBe('\'=HYPERLINK("http://evil","click")');
    for (const r of rows) for (const c of r) expect(/^[=+\-@]/.test(c) && !/^-?\d/.test(c)).toBe(false);
  });

  it('leaves the figure empty and says why when a group is too small', async () => {
    const w = await setup();
    await seed(w);
    const rows = parseCsv((await w.manager.client.get(url(w, `/projects/${w.web.id}/export?${RANGE}`)).expect(200)).text);
    const week2 = rows.find((r) => r[0] === 'Cycle time' && r[1] === '2027-03-08' && r[2]!.includes('median'))!;
    expect(week2[3]).toBe('');
    expect(week2[4]).toBe('2');
    expect(week2[5]).toMatch(/Fewer than 5/);
    const whole = rows.find((r) => r[0] === 'Cycle time' && r[1] === 'Whole range' && r[2]!.includes('median'))!;
    expect(whole[3]).toBe('3');
  });

  it('is logged with the report name and filters, never the content', async () => {
    const w = await setup();
    await seed(w);
    const filter = JSON.stringify({ type: 'group', op: 'and', children: [{ type: 'condition', field: 'priority', operator: 'is_any_of', value: ['medium'] }] });
    await w.manager.client.get(url(w, `/projects/${w.web.id}/export?${RANGE}&filter=${encodeURIComponent(filter)}`)).expect(200);
    expect(await activityActions(w.org.id)).toContain('report.exported');
    const entry = await prisma.activityLog.findFirstOrThrow({ where: { organizationId: w.org.id, action: 'report.exported' } });
    const meta = (typeof entry.metadata === 'string' ? JSON.parse(entry.metadata) : entry.metadata) as Record<string, unknown>;
    expect(meta).toMatchObject({ report: 'project', projectId: w.web.id, from: FROM, to: TO, groupBy: 'week', filter });
    const text = JSON.stringify(meta);
    expect(text).not.toContain('Cycle time');
    expect(text).not.toMatch(/"A"|Some work/);
    // A refused export writes nothing.
    await w.ann.client.get(url(w, `/organization/export?${RANGE}`)).expect(403);
    expect(await prisma.activityLog.count({ where: { organizationId: w.org.id, action: 'report.exported' } })).toBe(1);
  });

  it('is limited to a few exports an hour per person', async () => {
    const w = await setup();
    const limited = createApp({ rateLimit: { enabled: true, store: 'memory' } });
    const c = client(limited);
    await c.post('/auth/login', { email: 'manager@example.com', password: PASSWORD }).expect(200);
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) statuses.push((await c.get(url(w, `/organization/export?${RANGE}`))).status);
    expect(statuses).toEqual([200, 200, 200, 200, 200, 429]);
    const d = client(limited);
    await d.post('/auth/login', { email: 'owner@example.com', password: PASSWORD }).expect(200);
    expect((await d.get(url(w, `/organization/export?${RANGE}`))).status).toBe(200);
  });
});

describe('a large workspace', () => {
  it('aggregates 20,000 issues in the database without loading them', async () => {
    const w = await setup();
    const ids = await statusIds(w);
    const type = await prisma.issueType.findFirstOrThrow({ where: { organizationId: w.org.id } });
    const N = 20_000;
    const base = Date.parse('2027-03-01T05:00:00Z');
    const rows = Array.from({ length: N }, (_, i) => ({
      organizationId: w.org.id,
      projectId: w.web.id,
      number: 1000 + i,
      typeId: type.id,
      statusId: i % 4 === 0 ? ids.done : ids.todo,
      title: `Bulk ${i}`,
      reporterId: w.ann.membershipId,
      createdAt: new Date(base + (i % 10) * 86_400_000),
    }));
    for (let i = 0; i < N; i += 2_000) await prisma.issue.createMany({ data: rows.slice(i, i + 2_000) });
    const done = await prisma.issue.findMany({ where: { organizationId: w.org.id, statusId: ids.done, number: { gte: 1000 } }, select: { id: true, createdAt: true } });
    const history = done.flatMap((d) => [
      { organizationId: w.org.id, issueId: d.id, toStatusId: ids.in_progress, createdAt: new Date(d.createdAt.getTime() + 3_600_000) },
      { organizationId: w.org.id, issueId: d.id, toStatusId: ids.done, createdAt: new Date(d.createdAt.getTime() + 2 * 86_400_000) },
    ]);
    for (let i = 0; i < history.length; i += 5_000) await prisma.issueStatusHistory.createMany({ data: history.slice(i, i + 5_000) });

    const started = Date.now();
    const r = await report(w, w.owner, `/projects/${w.web.id}`, 'from=2027-03-01&to=2027-03-31');
    const elapsed = Date.now() - started;
    expect(r.flow.totals.created).toBe(N);
    expect(r.flow.totals.completed).toBe(N / 4);
    expect(r.flow.cycleTime.count).toBe(N / 4);
    expect(elapsed).toBeLessThan(30_000);
    // The approach: ids copied in batches of at most 5,000, then a fixed handful of aggregate
    // statements, none of which returns more than a few rows per period or bucket.
    expect(reportMetrics.idsLoaded).toBe(N);
    expect(reportMetrics.scopeBatches).toBe(Math.ceil(N / 5_000));
    expect(reportMetrics.statements).toBeLessThan(40);
    expect(reportMetrics.maxRowsReturned).toBeLessThanOrEqual(60);

    // The organization report reads the same way.
    await report(w, w.owner, '/organization', 'from=2027-03-01&to=2027-03-31');
    expect(reportMetrics.statements).toBeLessThan(40);
    expect(reportMetrics.maxRowsReturned).toBeLessThanOrEqual(60);
  }, 180_000);
});
