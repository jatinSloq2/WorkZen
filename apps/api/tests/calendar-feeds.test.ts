import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { fold, toIcs } from '../src/modules/calendar/ics';
import { makeIssue, privateProject, world, type World } from './accountability-helpers';
import { app, resetDatabase } from './helpers';

beforeEach(resetDatabase);

const url = (w: World) => `${w.base}/calendar-feeds`;
const enable = (w: World) => w.owner.put(`${url(w)}/settings`, { enabled: true }).expect(200);
async function link(w: World, kind: string, who = w.owner) {
  const res = await who.post(`${url(w)}/${kind}`, {}).expect(201);
  return new URL(res.body.data.url as string).pathname;
}
const read = (path: string) => request(app).get(path);

describe('ics writer', () => {
  it('escapes text, ends all-day events on the day after and folds long lines', () => {
    const ics = toIcs('A', [{ uid: '1', start: '2026-12-31', end: '2026-12-31', summary: 'a, b; c' }]);
    expect(ics).toContain('DTSTART;VALUE=DATE:20261231');
    expect(ics).toContain('DTEND;VALUE=DATE:20270101');
    expect(ics).toContain('SUMMARY:a\\, b\\; c');
    expect(fold('é'.repeat(100)).split('\r\n').every((l) => Buffer.byteLength(l) <= 75)).toBe(true);
  });
});

describe('calendar feeds', () => {
  it('is off by default', async () => {
    const w = await world();
    await w.owner.post(`${url(w)}/my_due`, {}).expect(409);
  });

  it('shows only what the member can see, and stops when revoked or turned off', async () => {
    const w = await world();
    await enable(w);
    const sec = await privateProject(w);
    await makeIssue(w, w.web.id, { title: 'Mine', assigneeId: w.ann.membershipId, dueDate: '2027-01-15' });
    await makeIssue(w, sec.id, { title: 'Hidden', assigneeId: w.ann.membershipId, dueDate: '2027-01-16' });
    // Ann loses the private project: her feed must lose its issue with it.
    await prisma.projectMember.deleteMany({ where: { projectId: sec.id, memberId: w.ann.membershipId } });

    const path = await link(w, 'my_due', w.ann.client);
    const res = await read(path).expect(200);
    expect(res.headers['content-type']).toContain('text/calendar');
    expect(res.text).toContain('Mine');
    expect(res.text).not.toContain('Hidden');

    const newer = await link(w, 'my_due', w.ann.client);
    await read(path).expect(404);
    await read(newer).expect(200);
    await w.owner.put(`${url(w)}/settings`, { enabled: false }).expect(200);
    await read(newer).expect(404);
  });

  it('shows team leave as Away, and only to people who approve leave', async () => {
    const w = await world();
    await enable(w);
    await prisma.timeOffEntry.create({
      data: {
        organizationId: w.org.id,
        memberId: w.dan.membershipId,
        startDate: new Date('2027-01-10'),
        endDate: new Date('2027-01-11'),
        type: 'sick',
        status: 'approved',
      },
    });
    const res = await read(await link(w, 'team_time_off')).expect(200);
    expect(res.text).toContain('Away');
    expect(res.text).not.toContain('sick');
    await w.dan.client.post(`${url(w)}/team_time_off`, {}).expect(403);
  });

  it('stops for a removed member and a suspended workspace', async () => {
    const w = await world();
    await enable(w);
    const mine = await link(w, 'holidays', w.dan.client);
    await read(mine).expect(200);
    await prisma.organization.update({ where: { id: w.org.id }, data: { suspendedAt: new Date() } });
    await read(mine).expect(404);
    await prisma.organization.update({ where: { id: w.org.id }, data: { suspendedAt: null } });
    await w.owner.delete(`${w.base}/members/${w.dan.membershipId}`).expect(200);
    await read(mine).expect(404);
  });
});
