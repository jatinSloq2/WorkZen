import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { activityActions, addMember, createOrg, resetDatabase, resetKeepingUsers, signedInClient } from './helpers';

// The accounts of this file are made once and reused; every test still gets fresh workspaces.
beforeAll(resetDatabase);
beforeEach(resetKeepingUsers);

async function setup() {
  const owner = await signedInClient('owner@example.com', 'Olive Owner');
  const org = await createOrg(owner, 'Acme Studio', { timezone: 'Asia/Kolkata' });
  const admin = await addMember(owner, org.id, 'admin@example.com', 'admin', 'Adam Admin');
  const manager = await addMember(owner, org.id, 'manager@example.com', 'manager', 'Mia Manager');
  const lead = await addMember(owner, org.id, 'lead@example.com', 'team_lead', 'Lena Lead');
  const employee = await addMember(owner, org.id, 'emp@example.com', 'employee', 'Eli Employee');
  const viewer = await addMember(owner, org.id, 'viewer@example.com', 'viewer', 'Vera Viewer');
  const team = (
    await owner
      .post(`/organizations/${org.id}/teams`, { name: 'Alpha', leadMemberIds: [lead.membershipId] })
      .expect(201)
  ).body.data.team;
  return { owner, org, admin, manager, lead, employee, viewer, team };
}

const base = (orgId: string, rest = '') => `/organizations/${orgId}/holidays${rest}`;

async function orgCalendar(s: Awaited<ReturnType<typeof setup>>) {
  return (
    await s.owner.post(base(s.org.id, '/calendars'), { name: 'Company holidays' }).expect(201)
  ).body.data.calendar as { id: string };
}

describe('holiday calendars', () => {
  it('lets owners and admins create one workspace calendar and one per team', async () => {
    const s = await setup();
    const company = await orgCalendar(s);
    expect(company).toMatchObject({ name: 'Company holidays', team: null, holidayCount: 0 });

    await s.admin.client
      .post(base(s.org.id, '/calendars'), { name: 'Alpha days', teamId: s.team.id })
      .expect(201);

    // A second workspace calendar and a second team calendar are both refused.
    await s.owner.post(base(s.org.id, '/calendars'), { name: 'Another' }).expect(409);
    await s.owner
      .post(base(s.org.id, '/calendars'), { name: 'Again', teamId: s.team.id })
      .expect(409);

    const list = (await s.employee.client.get(base(s.org.id, '/calendars')).expect(200)).body.data;
    expect(list.calendars.map((c: { name: string }) => c.name)).toEqual([
      'Company holidays',
      'Alpha days',
    ]);
  });

  it('refuses a team from another organization', async () => {
    const s = await setup();
    const other = await signedInClient('other@example.com', 'Otto Other');
    const otherOrg = await createOrg(other, 'Other Co');
    const otherTeam = (
      await other.post(`/organizations/${otherOrg.id}/teams`, { name: 'Foreign' }).expect(201)
    ).body.data.team;
    await s.owner
      .post(base(s.org.id, '/calendars'), { name: 'Sneaky', teamId: otherTeam.id })
      .expect(422);
  });

  it('renames a calendar for owners and admins only, and logs it', async () => {
    const s = await setup();
    const cal = await orgCalendar(s);
    const url = base(s.org.id, `/calendars/${cal.id}`);
    const renamed = (await s.admin.client.patch(url, { name: 'India holidays' }).expect(200)).body
      .data.calendar;
    expect(renamed).toMatchObject({ id: cal.id, name: 'India holidays', team: null });
    expect(await activityActions(s.org.id)).toContain('holiday_calendar.updated');

    await s.admin.client.patch(url, { name: 'x' }).expect(422);
    for (const who of [s.manager, s.lead, s.employee, s.viewer]) {
      await who.client.patch(url, { name: 'Not allowed' }).expect(403);
    }
    const list = (await s.employee.client.get(base(s.org.id, '/calendars')).expect(200)).body.data;
    expect(list.calendars[0].name).toBe('India holidays');
  });

  it('deletes a team calendar with its team', async () => {
    const s = await setup();
    await s.owner
      .post(base(s.org.id, '/calendars'), { name: 'Alpha days', teamId: s.team.id })
      .expect(201);
    await s.owner.delete(`/organizations/${s.org.id}/teams/${s.team.id}`).expect(200);
    expect(await prisma.holidayCalendar.count({ where: { organizationId: s.org.id } })).toBe(0);
  });
});

describe('holidays', () => {
  it('adds, edits, lists by year and removes, and logs each change', async () => {
    const s = await setup();
    const cal = await orgCalendar(s);
    const path = base(s.org.id, `/calendars/${cal.id}/holidays`);

    const diwali = (await s.owner.post(path, { date: '2027-11-01', name: 'Diwali' }).expect(201))
      .body.data.holiday;
    expect(diwali).toMatchObject({ date: '2027-11-01', name: 'Diwali', halfDay: false });
    await s.owner.post(path, { date: '2028-01-26', name: 'Republic Day' }).expect(201);

    const y2027 = (await s.employee.client.get(`${path}?year=2027`).expect(200)).body.data;
    expect(y2027.holidays.map((h: { name: string }) => h.name)).toEqual(['Diwali']);
    expect((await s.employee.client.get(path).expect(200)).body.data.holidays).toHaveLength(2);

    const edited = (
      await s.owner
        .patch(base(s.org.id, `/holidays/${diwali.id}`), { halfDay: true, date: '2027-11-02' })
        .expect(200)
    ).body.data.holiday;
    expect(edited).toMatchObject({ date: '2027-11-02', halfDay: true });

    await s.owner.delete(base(s.org.id, `/holidays/${diwali.id}`)).expect(200);
    expect((await s.owner.get(path).expect(200)).body.data.holidays).toHaveLength(1);

    expect(await activityActions(s.org.id)).toEqual(
      expect.arrayContaining(['holiday.created', 'holiday.updated', 'holiday.deleted']),
    );
  });

  it('refuses a second holiday on the same date, and a bad date', async () => {
    const s = await setup();
    const cal = await orgCalendar(s);
    const path = base(s.org.id, `/calendars/${cal.id}/holidays`);
    await s.owner.post(path, { date: '2027-08-15', name: 'Independence Day' }).expect(201);
    const dup = await s.owner.post(path, { date: '2027-08-15', name: 'Again' }).expect(409);
    expect(dup.body.errors.date).toBeDefined();
    await s.owner.post(path, { date: '2027-02-30', name: 'Nope' }).expect(422);
  });

  it('imports a list: new dates are added, known dates updated, and a repeat changes nothing', async () => {
    const s = await setup();
    const cal = await orgCalendar(s);
    const path = base(s.org.id, `/calendars/${cal.id}/holidays/import`);
    await s.owner
      .post(base(s.org.id, `/calendars/${cal.id}/holidays`), {
        date: '2027-01-26',
        name: 'Republic day',
      })
      .expect(201);

    const list = {
      holidays: [
        { date: '2027-01-26', name: 'Republic Day' },
        { date: '2027-08-15', name: 'Independence Day' },
        { date: '2027-12-24', name: 'Christmas Eve', halfDay: true },
      ],
    };
    const first = (await s.admin.client.post(path, list).expect(200)).body.data;
    expect(first).toMatchObject({ created: 2, updated: 1 });
    const second = (await s.admin.client.post(path, list).expect(200)).body.data;
    expect(second).toMatchObject({ created: 0, updated: 0 });
    expect(await prisma.holiday.count({ where: { calendarId: cal.id } })).toBe(3);
  });

  it('refuses an import that repeats a date, and applies nothing', async () => {
    const s = await setup();
    const cal = await orgCalendar(s);
    await s.owner
      .post(base(s.org.id, `/calendars/${cal.id}/holidays/import`), {
        holidays: [
          { date: '2027-05-01', name: 'May Day' },
          { date: '2027-05-01', name: 'Labour Day' },
        ],
      })
      .expect(422);
    expect(await prisma.holiday.count({ where: { calendarId: cal.id } })).toBe(0);
  });
});

describe('who may change holidays', () => {
  it('lets everyone read but only owners and admins write', async () => {
    const s = await setup();
    const cal = await orgCalendar(s);
    const path = base(s.org.id, `/calendars/${cal.id}/holidays`);
    const holiday = (
      await s.owner.post(path, { date: '2027-10-02', name: 'Gandhi Jayanti' }).expect(201)
    ).body.data.holiday;

    for (const who of [s.manager, s.lead, s.employee, s.viewer]) {
      await who.client.get(base(s.org.id, '/calendars')).expect(200);
      await who.client.get(path).expect(200);
      await who.client.post(path, { date: '2027-10-03', name: 'Nope' }).expect(403);
      await who.client
        .patch(base(s.org.id, `/holidays/${holiday.id}`), { name: 'Nope' })
        .expect(403);
      await who.client.delete(base(s.org.id, `/holidays/${holiday.id}`)).expect(403);
      await who.client
        .post(`${path}/import`, { holidays: [{ date: '2027-10-04', name: 'Nope' }] })
        .expect(403);
      await who.client.post(base(s.org.id, '/calendars'), { name: 'Nope' }).expect(403);
      await who.client.delete(base(s.org.id, `/calendars/${cal.id}`)).expect(403);
    }
    expect(await prisma.holiday.count({ where: { calendarId: cal.id } })).toBe(1);
  });
});

describe('tenant isolation', () => {
  it("never shows or changes another organization's calendars and holidays", async () => {
    const s = await setup();
    const cal = await orgCalendar(s);
    const holiday = (
      await s.owner
        .post(base(s.org.id, `/calendars/${cal.id}/holidays`), {
          date: '2027-01-01',
          name: 'New Year',
        })
        .expect(201)
    ).body.data.holiday;

    const other = await signedInClient('other@example.com', 'Otto Other');
    const otherOrg = await createOrg(other, 'Other Co');

    // A stranger gets the workspace's own 404 on every route.
    await other.get(base(s.org.id, '/calendars')).expect(404);
    await other.post(base(s.org.id, '/calendars'), { name: 'Mine now' }).expect(404);

    // Through their own workspace, another tenant's ids are simply not found.
    const mine = (await other.get(base(otherOrg.id, '/calendars')).expect(200)).body.data;
    expect(mine.calendars).toEqual([]);
    await other.get(base(otherOrg.id, `/calendars/${cal.id}/holidays`)).expect(404);
    await other
      .post(base(otherOrg.id, `/calendars/${cal.id}/holidays`), {
        date: '2027-03-03',
        name: 'Nope',
      })
      .expect(404);
    await other
      .post(base(otherOrg.id, `/calendars/${cal.id}/holidays/import`), {
        holidays: [{ date: '2027-03-04', name: 'Nope' }],
      })
      .expect(404);
    await other.patch(base(otherOrg.id, `/calendars/${cal.id}`), { name: 'Hijacked' }).expect(404);
    await other.delete(base(otherOrg.id, `/calendars/${cal.id}`)).expect(404);
    await other
      .patch(base(otherOrg.id, `/holidays/${holiday.id}`), { name: 'Hijacked' })
      .expect(404);
    await other.delete(base(otherOrg.id, `/holidays/${holiday.id}`)).expect(404);

    const untouched = await prisma.holiday.findUniqueOrThrow({ where: { id: holiday.id } });
    expect(untouched.name).toBe('New Year');
  });
});
