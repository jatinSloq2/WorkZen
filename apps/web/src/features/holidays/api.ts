import type {
  CreateHolidayCalendarInput,
  HolidayCalendarDto,
  HolidayDto,
  HolidayInput,
  ImportHolidaysInput,
  ImportHolidaysResult,
  UpdateHolidayCalendarInput,
  UpdateHolidayInput,
} from '@work/shared';
import { api, queryString } from '@/lib/api-client';

const base = (orgId: string) => `/organizations/${orgId}/holidays`;

export const holidaysKey = (orgId: string) => ['holidays', orgId] as const;

export const holidaysApi = {
  calendars: (orgId: string) =>
    api<{ calendars: HolidayCalendarDto[] }>(`${base(orgId)}/calendars`).then((r) => r.calendars),
  createCalendar: (orgId: string, body: CreateHolidayCalendarInput) =>
    api<{ calendar: HolidayCalendarDto }>(`${base(orgId)}/calendars`, {
      method: 'POST',
      body,
    }).then((r) => r.calendar),
  renameCalendar: (orgId: string, calendarId: string, body: UpdateHolidayCalendarInput) =>
    api<{ calendar: HolidayCalendarDto }>(`${base(orgId)}/calendars/${calendarId}`, {
      method: 'PATCH',
      body,
    }).then((r) => r.calendar),
  removeCalendar: (orgId: string, calendarId: string) =>
    api<{ message: string }>(`${base(orgId)}/calendars/${calendarId}`, { method: 'DELETE' }),
  list: (orgId: string, calendarId: string, year?: number) =>
    api<{ calendar: HolidayCalendarDto; holidays: HolidayDto[] }>(
      `${base(orgId)}/calendars/${calendarId}/holidays${queryString({ year })}`,
    ),
  create: (orgId: string, calendarId: string, body: HolidayInput) =>
    api<{ holiday: HolidayDto }>(`${base(orgId)}/calendars/${calendarId}/holidays`, {
      method: 'POST',
      body,
    }).then((r) => r.holiday),
  update: (orgId: string, holidayId: string, body: UpdateHolidayInput) =>
    api<{ holiday: HolidayDto }>(`${base(orgId)}/holidays/${holidayId}`, {
      method: 'PATCH',
      body,
    }).then((r) => r.holiday),
  remove: (orgId: string, holidayId: string) =>
    api<{ message: string }>(`${base(orgId)}/holidays/${holidayId}`, { method: 'DELETE' }),
  import: (orgId: string, calendarId: string, body: ImportHolidaysInput) =>
    api<ImportHolidaysResult>(`${base(orgId)}/calendars/${calendarId}/holidays/import`, {
      method: 'POST',
      body,
    }),
};
