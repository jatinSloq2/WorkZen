import type { Request, Response } from 'express';
import type {
  CreateHolidayCalendarInput,
  HolidayInput,
  HolidayListQuery,
  ImportHolidaysInput,
  UpdateHolidayCalendarInput,
  UpdateHolidayInput,
} from '@work/shared';
import { ok } from '../../lib/http';
import { orgContext } from '../../middleware/organization';
import { parsedQuery } from '../../middleware/validate';
import * as service from './holidays.service';

const calendarId = (req: Request) => String(req.params.calendarId);
const holidayId = (req: Request) => String(req.params.holidayId);

export async function listCalendars(req: Request, res: Response) {
  ok(res, await service.listCalendars(orgContext(req)));
}

export async function createCalendar(req: Request, res: Response) {
  const calendar = await service.createCalendar(
    orgContext(req),
    req.body as CreateHolidayCalendarInput,
  );
  ok(res, { calendar }, 201);
}

export async function updateCalendar(req: Request, res: Response) {
  const calendar = await service.updateCalendar(
    orgContext(req),
    calendarId(req),
    req.body as UpdateHolidayCalendarInput,
  );
  ok(res, { calendar });
}

export async function removeCalendar(req: Request, res: Response) {
  await service.removeCalendar(orgContext(req), calendarId(req));
  ok(res, { message: 'Holiday calendar deleted' });
}

export async function listHolidays(req: Request, res: Response) {
  ok(
    res,
    await service.listHolidays(
      orgContext(req),
      calendarId(req),
      parsedQuery<HolidayListQuery>(req),
    ),
  );
}

export async function createHoliday(req: Request, res: Response) {
  const holiday = await service.createHoliday(
    orgContext(req),
    calendarId(req),
    req.body as HolidayInput,
  );
  ok(res, { holiday }, 201);
}

export async function importHolidays(req: Request, res: Response) {
  ok(
    res,
    await service.importHolidays(orgContext(req), calendarId(req), req.body as ImportHolidaysInput),
  );
}

export async function updateHoliday(req: Request, res: Response) {
  const holiday = await service.updateHoliday(
    orgContext(req),
    holidayId(req),
    req.body as UpdateHolidayInput,
  );
  ok(res, { holiday });
}

export async function removeHoliday(req: Request, res: Response) {
  await service.removeHoliday(orgContext(req), holidayId(req));
  ok(res, { message: 'Holiday removed' });
}
