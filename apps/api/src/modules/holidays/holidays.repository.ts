import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';

type Db = Prisma.TransactionClient;

const calendarInclude = {
  team: { select: { id: true, name: true } },
  _count: { select: { holidays: true } },
} as const;

export type CalendarRow = Prisma.HolidayCalendarGetPayload<{ include: typeof calendarInclude }>;

/** A calendar date as stored: midnight UTC of that day. */
export const dateOf = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
export const isoOf = (date: Date) => date.toISOString().slice(0, 10);

// ---------- Calendars ----------

export async function listCalendars(organizationId: string) {
  const rows = await prisma.holidayCalendar.findMany({
    where: { organizationId },
    include: calendarInclude,
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
  });
  // The workspace calendar first, then team calendars by name.
  return [...rows.filter((r) => !r.teamId), ...rows.filter((r) => r.teamId)];
}

export const findCalendar = (organizationId: string, id: string, db: Db = prisma) =>
  db.holidayCalendar.findFirst({ where: { id, organizationId }, include: calendarInclude });

export const createCalendar = (data: Prisma.HolidayCalendarUncheckedCreateInput, db: Db = prisma) =>
  db.holidayCalendar.create({ data, include: calendarInclude });

export const updateCalendar = (id: string, name: string, db: Db = prisma) =>
  db.holidayCalendar.update({ where: { id }, data: { name }, include: calendarInclude });

/** Its holidays go with it (ON DELETE CASCADE). */
export const deleteCalendar = (id: string, db: Db = prisma) =>
  db.holidayCalendar.delete({ where: { id } });

export const findTeamInOrg = (organizationId: string, teamId: string) =>
  prisma.team.findFirst({
    where: { id: teamId, organizationId },
    select: { id: true, name: true },
  });

// ---------- Holidays ----------

export const listHolidays = (organizationId: string, calendarId: string, year?: number) =>
  prisma.holiday.findMany({
    where: {
      organizationId,
      calendarId,
      ...(year ? { date: { gte: dateOf(`${year}-01-01`), lte: dateOf(`${year}-12-31`) } } : {}),
    },
    orderBy: [{ date: 'asc' }, { id: 'asc' }],
  });

export const findHoliday = (organizationId: string, id: string, db: Db = prisma) =>
  db.holiday.findFirst({ where: { id, organizationId } });

export const countHolidays = (organizationId: string, calendarId: string, db: Db = prisma) =>
  db.holiday.count({ where: { organizationId, calendarId } });

export const findHolidaysOnDates = (
  organizationId: string,
  calendarId: string,
  dates: Date[],
  db: Db = prisma,
) => db.holiday.findMany({ where: { organizationId, calendarId, date: { in: dates } } });

export const createHoliday = (data: Prisma.HolidayUncheckedCreateInput, db: Db = prisma) =>
  db.holiday.create({ data });

export const updateHoliday = (
  id: string,
  data: Prisma.HolidayUncheckedUpdateInput,
  db: Db = prisma,
) => db.holiday.update({ where: { id }, data });

export const deleteHoliday = (id: string, db: Db = prisma) => db.holiday.delete({ where: { id } });

/**
 * Holidays that apply to one person in a date range: the workspace calendar plus the calendars
 * of the teams they belong to. Phase 10's workload calculation reads this.
 */
export const listHolidaysForMember = (
  organizationId: string,
  memberId: string,
  from: Date,
  to: Date,
) =>
  prisma.holiday.findMany({
    where: {
      organizationId,
      date: { gte: from, lte: to },
      calendar: {
        OR: [{ teamId: null }, { team: { members: { some: { memberId } } } }],
      },
    },
    orderBy: { date: 'asc' },
  });
