import { Router } from 'express';
import {
  createHolidayCalendarSchema,
  holidayListQuerySchema,
  holidaySchema,
  importHolidaysSchema,
  updateHolidayCalendarSchema,
  updateHolidaySchema,
} from '@work/shared';
import { requirePermission } from '../../middleware/organization';
import { validateBody, validateQuery } from '../../middleware/validate';
import * as c from './holidays.controller';

/**
 * Mounted at /organizations/:orgId/holidays, after the tenant gate. Everyone in the workspace
 * can read (`members.view`); only owners and admins change anything (`holidays.manage`).
 */
export function createHolidaysRouter() {
  const r = Router({ mergeParams: true });
  const read = requirePermission('members.view');
  const manage = requirePermission('holidays.manage');

  r.get('/calendars', read, c.listCalendars);
  r.post('/calendars', validateBody(createHolidayCalendarSchema), manage, c.createCalendar);
  r.patch(
    '/calendars/:calendarId',
    validateBody(updateHolidayCalendarSchema),
    manage,
    c.updateCalendar,
  );
  r.delete('/calendars/:calendarId', manage, c.removeCalendar);

  r.get(
    '/calendars/:calendarId/holidays',
    read,
    validateQuery(holidayListQuerySchema),
    c.listHolidays,
  );
  r.post('/calendars/:calendarId/holidays', validateBody(holidaySchema), manage, c.createHoliday);
  r.post(
    '/calendars/:calendarId/holidays/import',
    validateBody(importHolidaysSchema),
    manage,
    c.importHolidays,
  );
  r.patch('/holidays/:holidayId', validateBody(updateHolidaySchema), manage, c.updateHoliday);
  r.delete('/holidays/:holidayId', manage, c.removeHoliday);
  return r;
}
