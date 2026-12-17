import type {
  CreateHolidayCalendarInput,
  HolidayCalendarDto,
  HolidayDto,
  HolidayInput,
  HolidayListQuery,
  ImportHolidaysInput,
  ImportHolidaysResult,
  UpdateHolidayCalendarInput,
  UpdateHolidayInput,
} from '@work/shared';
import { MAX_HOLIDAYS_PER_CALENDAR } from '@work/shared';
import { AppError, fieldError, isUniqueViolation } from '../../lib/errors';
import { prisma } from '../../lib/prisma';
import type { OrgContext } from '../../middleware/organization';
import * as audit from '../audit/audit.service';
import * as repo from './holidays.repository';

const calendarNotFound = () =>
  new AppError(404, 'HOLIDAY_CALENDAR_NOT_FOUND', 'Holiday calendar not found');
const holidayNotFound = () => new AppError(404, 'HOLIDAY_NOT_FOUND', 'Holiday not found');
const dateTaken = (field = 'date') =>
  fieldError(409, 'HOLIDAY_EXISTS', field, 'This calendar already has a holiday on that date');
const calendarFull = () =>
  new AppError(
    409,
    'HOLIDAY_LIMIT',
    `A calendar can have up to ${MAX_HOLIDAYS_PER_CALENDAR} holidays`,
  );

export const toCalendarDto = (row: repo.CalendarRow): HolidayCalendarDto => ({
  id: row.id,
  name: row.name,
  team: row.team ? { id: row.team.id, name: row.team.name } : null,
  holidayCount: row._count.holidays,
});

type HolidayRow = NonNullable<Awaited<ReturnType<typeof repo.findHoliday>>>;
export const toHolidayDto = (row: HolidayRow): HolidayDto => ({
  id: row.id,
  calendarId: row.calendarId,
  date: repo.isoOf(row.date),
  name: row.name,
  halfDay: row.halfDay,
});

// ---------- Calendars ----------

/** Reading needs no permission beyond membership: everyone's hours depend on these dates. */
export async function listCalendars(ctx: OrgContext) {
  const rows = await repo.listCalendars(ctx.organization.id);
  return { calendars: rows.map(toCalendarDto) };
}

export async function createCalendar(ctx: OrgContext, input: CreateHolidayCalendarInput) {
  const { organization, user } = ctx;
  const teamId = input.teamId ?? null;
  // The composite key would refuse another tenant's team anyway; this gives a clean field error.
  if (teamId && !(await repo.findTeamInOrg(organization.id, teamId))) {
    throw fieldError(422, 'VALIDATION_FAILED', 'teamId', 'Choose a team from this workspace');
  }
  try {
    return await prisma.$transaction(async (tx) => {
      const row = await repo.createCalendar(
        {
          organizationId: organization.id,
          teamId,
          scopeKey: teamId ?? 'org',
          name: input.name,
        },
        tx,
      );
      await audit.record(tx, {
        organizationId: organization.id,
        actorId: user.id,
        action: 'holiday_calendar.created',
        resourceType: 'holiday_calendar',
        resourceId: row.id,
        metadata: { name: row.name, team: row.team?.name ?? null },
      });
      return toCalendarDto(row);
    });
  } catch (err) {
    if (isUniqueViolation(err)) {
      throw new AppError(
        409,
        'HOLIDAY_CALENDAR_EXISTS',
        teamId
          ? 'This team already has a holiday calendar'
          : 'The workspace already has a holiday calendar',
      );
    }
    throw err;
  }
}

export async function updateCalendar(
  ctx: OrgContext,
  calendarId: string,
  input: UpdateHolidayCalendarInput,
) {
  const { organization, user } = ctx;
  const current = await repo.findCalendar(organization.id, calendarId);
  if (!current) throw calendarNotFound();
  if (current.name === input.name) return toCalendarDto(current);
  return prisma.$transaction(async (tx) => {
    const row = await repo.updateCalendar(current.id, input.name, tx);
    await audit.record(tx, {
      organizationId: organization.id,
      actorId: user.id,
      action: 'holiday_calendar.updated',
      resourceType: 'holiday_calendar',
      resourceId: current.id,
      metadata: { changes: { name: { from: current.name, to: row.name } } },
    });
    return toCalendarDto(row);
  });
}

export async function removeCalendar(ctx: OrgContext, calendarId: string) {
  const { organization, user } = ctx;
  const current = await repo.findCalendar(organization.id, calendarId);
  if (!current) throw calendarNotFound();
  await prisma.$transaction(async (tx) => {
    await repo.deleteCalendar(current.id, tx);
    await audit.record(tx, {
      organizationId: organization.id,
      actorId: user.id,
      action: 'holiday_calendar.deleted',
      resourceType: 'holiday_calendar',
      resourceId: current.id,
      metadata: {
        name: current.name,
        team: current.team?.name ?? null,
        holidaysRemoved: current._count.holidays,
      },
    });
  });
}

// ---------- Holidays ----------

export async function listHolidays(ctx: OrgContext, calendarId: string, query: HolidayListQuery) {
  const calendar = await repo.findCalendar(ctx.organization.id, calendarId);
  if (!calendar) throw calendarNotFound();
  const rows = await repo.listHolidays(ctx.organization.id, calendar.id, query.year);
  return { calendar: toCalendarDto(calendar), holidays: rows.map(toHolidayDto) };
}

export async function createHoliday(ctx: OrgContext, calendarId: string, input: HolidayInput) {
  const { organization, user } = ctx;
  const calendar = await repo.findCalendar(organization.id, calendarId);
  if (!calendar) throw calendarNotFound();
  if ((await repo.countHolidays(organization.id, calendar.id)) >= MAX_HOLIDAYS_PER_CALENDAR) {
    throw calendarFull();
  }
  try {
    return await prisma.$transaction(async (tx) => {
      const row = await repo.createHoliday(
        {
          organizationId: organization.id,
          calendarId: calendar.id,
          date: repo.dateOf(input.date),
          name: input.name,
          halfDay: input.halfDay,
        },
        tx,
      );
      await audit.record(tx, {
        organizationId: organization.id,
        actorId: user.id,
        action: 'holiday.created',
        resourceType: 'holiday',
        resourceId: row.id,
        metadata: { calendar: calendar.name, date: input.date, name: row.name },
      });
      return toHolidayDto(row);
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw dateTaken();
    throw err;
  }
}

export async function updateHoliday(ctx: OrgContext, holidayId: string, input: UpdateHolidayInput) {
  const { organization, user } = ctx;
  const current = await repo.findHoliday(organization.id, holidayId);
  if (!current) throw holidayNotFound();

  const changes: Record<string, { from: unknown; to: unknown }> = {};
  if (input.date !== undefined && input.date !== repo.isoOf(current.date)) {
    changes.date = { from: repo.isoOf(current.date), to: input.date };
  }
  if (input.name !== undefined && input.name !== current.name) {
    changes.name = { from: current.name, to: input.name };
  }
  if (input.halfDay !== undefined && input.halfDay !== current.halfDay) {
    changes.halfDay = { from: current.halfDay, to: input.halfDay };
  }
  if (Object.keys(changes).length === 0) return toHolidayDto(current);

  try {
    return await prisma.$transaction(async (tx) => {
      const row = await repo.updateHoliday(
        current.id,
        {
          date: input.date ? repo.dateOf(input.date) : undefined,
          name: input.name,
          halfDay: input.halfDay,
        },
        tx,
      );
      await audit.record(tx, {
        organizationId: organization.id,
        actorId: user.id,
        action: 'holiday.updated',
        resourceType: 'holiday',
        resourceId: current.id,
        metadata: { name: row.name, changes },
      });
      return toHolidayDto(row);
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw dateTaken();
    throw err;
  }
}

export async function removeHoliday(ctx: OrgContext, holidayId: string) {
  const { organization, user } = ctx;
  const current = await repo.findHoliday(organization.id, holidayId);
  if (!current) throw holidayNotFound();
  await prisma.$transaction(async (tx) => {
    await repo.deleteHoliday(current.id, tx);
    await audit.record(tx, {
      organizationId: organization.id,
      actorId: user.id,
      action: 'holiday.deleted',
      resourceType: 'holiday',
      resourceId: current.id,
      metadata: { date: repo.isoOf(current.date), name: current.name },
    });
  });
}

/**
 * All or nothing. A date already in the calendar is updated; a new date is added. Importing the
 * same list twice therefore changes nothing the second time.
 */
export async function importHolidays(
  ctx: OrgContext,
  calendarId: string,
  input: ImportHolidaysInput,
): Promise<ImportHolidaysResult> {
  const { organization, user } = ctx;
  const calendar = await repo.findCalendar(organization.id, calendarId);
  if (!calendar) throw calendarNotFound();

  const dates = input.holidays.map((h) => repo.dateOf(h.date));
  const existing = await repo.findHolidaysOnDates(organization.id, calendar.id, dates);
  const byDate = new Map(existing.map((e) => [repo.isoOf(e.date), e]));
  const added = input.holidays.length - byDate.size;
  if (calendar._count.holidays + added > MAX_HOLIDAYS_PER_CALENDAR) throw calendarFull();

  return prisma.$transaction(async (tx) => {
    let created = 0;
    let updated = 0;
    const rows: HolidayRow[] = [];
    for (const h of input.holidays) {
      const found = byDate.get(h.date);
      if (found) {
        if (found.name === h.name && found.halfDay === h.halfDay) {
          rows.push(found);
          continue;
        }
        rows.push(await repo.updateHoliday(found.id, { name: h.name, halfDay: h.halfDay }, tx));
        updated += 1;
      } else {
        rows.push(
          await repo.createHoliday(
            {
              organizationId: organization.id,
              calendarId: calendar.id,
              date: repo.dateOf(h.date),
              name: h.name,
              halfDay: h.halfDay,
            },
            tx,
          ),
        );
        created += 1;
      }
    }
    await audit.record(tx, {
      organizationId: organization.id,
      actorId: user.id,
      action: 'holiday.imported',
      resourceType: 'holiday_calendar',
      resourceId: calendar.id,
      metadata: { calendar: calendar.name, created, updated },
    });
    return { created, updated, holidays: rows.map(toHolidayDto) };
  });
}
