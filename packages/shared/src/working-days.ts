import { z } from 'zod';

/** ISO weekdays: 1 is Monday, 7 is Sunday. */
export const WEEKDAY_NAMES = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
] as const;

export const DEFAULT_WORKING_DAYS = [1, 2, 3, 4, 5];

/** Stored as a bit mask: Monday is 1, Tuesday 2, Wednesday 4 ... Sunday 64. Monday to Friday is 31. */
export const DEFAULT_WORKING_DAYS_MASK = 31;

export function workingDaysToMask(days: readonly number[]): number {
  return days.reduce((mask, d) => mask | (1 << (d - 1)), 0);
}

export function maskToWorkingDays(mask: number): number[] {
  return [1, 2, 3, 4, 5, 6, 7].filter((d) => (mask & (1 << (d - 1))) !== 0);
}

export const workingDaysSchema = z
  .array(z.number().int().min(1).max(7), { invalid_type_error: 'Choose the working days' })
  .min(1, 'Choose at least one working day')
  .max(7)
  .transform((days) => [...new Set(days)].sort((a, b) => a - b));
