import { z } from 'zod';
import { dateOnlySchema } from './people';

// ---------- Limits ----------

export const MAX_HOLIDAYS_PER_CALENDAR = 800;
export const MAX_HOLIDAY_IMPORT = 400;

// ---------- Fields ----------

export const holidayNameSchema = z
  .string({ required_error: 'Enter a name' })
  .trim()
  .min(2, 'Use at least 2 characters')
  .max(120, 'Use 120 characters or fewer');

export const holidayCalendarNameSchema = z
  .string({ required_error: 'Enter a name' })
  .trim()
  .min(2, 'Use at least 2 characters')
  .max(80, 'Use 80 characters or fewer');

// ---------- Requests ----------

/** Without `teamId` the calendar is the workspace calendar. There is at most one of each. */
export const createHolidayCalendarSchema = z.object({
  name: holidayCalendarNameSchema,
  teamId: z.string().uuid('Choose a team').nullable().optional(),
});
export const updateHolidayCalendarSchema = z.object({ name: holidayCalendarNameSchema });

export const holidaySchema = z.object({
  date: dateOnlySchema,
  name: holidayNameSchema,
  halfDay: z.boolean().default(false),
});
export const updateHolidaySchema = z
  .object({
    date: dateOnlySchema.optional(),
    name: holidayNameSchema.optional(),
    halfDay: z.boolean().optional(),
  })
  .refine((v) => v.date !== undefined || v.name !== undefined || v.halfDay !== undefined, {
    message: 'Change at least one field',
  });

/**
 * A list of holidays. A date that already exists in the calendar is updated, not duplicated,
 * so importing the same list twice changes nothing. A date repeated inside the list is refused.
 */
export const importHolidaysSchema = z
  .object({
    holidays: z
      .array(holidaySchema, { invalid_type_error: 'Send the holidays as a list' })
      .min(1, 'Add at least one holiday')
      .max(MAX_HOLIDAY_IMPORT, `Import at most ${MAX_HOLIDAY_IMPORT} holidays at a time`),
  })
  .superRefine((v, ctx) => {
    const seen = new Set<string>();
    v.holidays.forEach((h, i) => {
      if (seen.has(h.date)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['holidays', i, 'date'],
          message: `${h.date} appears more than once`,
        });
      }
      seen.add(h.date);
    });
  });

export const holidayListQuerySchema = z.object({
  /** Calendar year. Omit for every holiday in the calendar. */
  year: z.coerce.number().int().min(1970).max(2200).optional(),
});

export type CreateHolidayCalendarInput = z.infer<typeof createHolidayCalendarSchema>;
export type UpdateHolidayCalendarInput = z.infer<typeof updateHolidayCalendarSchema>;
export type HolidayInput = z.infer<typeof holidaySchema>;
export type HolidayForm = z.input<typeof holidaySchema>;
export type UpdateHolidayInput = z.infer<typeof updateHolidaySchema>;
export type ImportHolidaysInput = z.infer<typeof importHolidaysSchema>;
export type HolidayListQuery = z.infer<typeof holidayListQuerySchema>;

// ---------- Responses ----------

export type HolidayCalendarDto = {
  id: string;
  name: string;
  /** Null for the workspace calendar. */
  team: { id: string; name: string } | null;
  holidayCount: number;
};

export type HolidayDto = {
  id: string;
  calendarId: string;
  /** "YYYY-MM-DD" */
  date: string;
  name: string;
  halfDay: boolean;
};

export type ImportHolidaysResult = { created: number; updated: number; holidays: HolidayDto[] };
