import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { makeIssue, privateProject, world, type World } from './accountability-helpers';
import { resetDatabase } from './helpers';

beforeEach(resetDatabase);

const url = (w: World, extra = '') => `${w.base}/calendar?from=2027-01-01&to=2027-01-31${extra}`;
const titles = (body: { data: { issues: { title: string }[] } }) =>
  body.data.issues.map((i) => i.title);

describe('calendar month view', () => {
  it('shows only issues the person can see', async () => {
    const w = await world();
    const sec = await privateProject(w);
    await makeIssue(w, w.web.id, { title: 'Open', dueDate: '2027-01-10' });
    await makeIssue(w, sec.id, { title: 'Hidden', dueDate: '2027-01-11' });
    const dan = await w.dan.client.get(url(w, '&scope=all')).expect(200);
    expect(titles(dan.body)).toEqual(['Open']);
    const mine = await w.dan.client.get(url(w)).expect(200);
    expect(titles(mine.body)).toEqual([]);
  });

  it('says only Away for other people, and only to those who approve leave', async () => {
    const w = await world();
    await prisma.timeOffEntry.create({
      data: {
        organizationId: w.org.id,
        memberId: w.dan.membershipId,
        startDate: new Date('2027-01-05'),
        endDate: new Date('2027-01-06'),
        type: 'sick',
        status: 'approved',
      },
    });
    const owner = await w.owner.get(url(w, '&scope=all')).expect(200);
    expect(JSON.stringify(owner.body.data.timeOff)).toContain('Away');
    expect(JSON.stringify(owner.body.data.timeOff)).not.toContain('sick');
    const other = await w.ann.client.get(url(w, '&scope=all')).expect(200);
    expect(other.body.data.timeOff).toHaveLength(0);
  });

  it('refuses a very long range and another workspace', async () => {
    const w = await world();
    await w.owner.get(`${w.base}/calendar?from=2027-01-01&to=2027-12-31`).expect(422);
    await w.other.get(url(w)).expect(404);
  });
});
