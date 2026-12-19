import { z } from 'zod';
import type { MemberRefDto } from './accountability';
import { dateOnlySchema } from './people';

/**
 * Daily updates (Phase 9). One per person per day, with three short texts and links to issues.
 * Editable on the day it belongs to (the day in the organization's time zone), readable by
 * teammates who can see the linked issues. No counts, no streaks, no "who has not posted".
 */

export const DAILY_UPDATE_TEXT_MAX = 2000;
export const MAX_DAILY_UPDATE_ISSUES = 20;
/** The team feed shows one day at a time. */
export const MAX_FEED_UPDATES = 200;

const text = z
  .string()
  .trim()
  .max(DAILY_UPDATE_TEXT_MAX, `Use ${DAILY_UPDATE_TEXT_MAX} characters or fewer`)
  .transform((v) => (v === '' ? null : v))
  .nullable()
  .optional();

export const saveDailyUpdateSchema = z
  .object({
    done: text,
    next: text,
    blocked: text,
    issueIds: z
      .array(z.string().uuid('Choose an issue'))
      .max(MAX_DAILY_UPDATE_ISSUES, `Link at most ${MAX_DAILY_UPDATE_ISSUES} issues`)
      .default([])
      .transform((ids) => [...new Set(ids)]),
  })
  .refine((v) => Boolean(v.done) || Boolean(v.next) || Boolean(v.blocked) || v.issueIds.length > 0, {
    message: 'Write something, or link an issue',
    path: ['done'],
  });
export type SaveDailyUpdateInput = z.infer<typeof saveDailyUpdateSchema>;

export const dailyFeedQuerySchema = z.object({
  /** A team the caller belongs to (any team for owners and admins). Defaults to the first one. */
  teamId: z.string().uuid().optional(),
  /** The day to show. Defaults to today in the organization's time zone. */
  date: dateOnlySchema.optional(),
});
export type DailyFeedQuery = z.infer<typeof dailyFeedQuerySchema>;

export const myDailyUpdateQuerySchema = z.object({
  /** Any day to read (your own). Only today can be written. Defaults to today. */
  date: dateOnlySchema.optional(),
});
export type MyDailyUpdateQuery = z.infer<typeof myDailyUpdateQuerySchema>;

// ---------- Responses ----------

export type DailyUpdateIssueDto = {
  id: string;
  key: string;
  title: string;
  status: { id: string; name: string; category: string };
};

export type DailyUpdateDto = {
  id: string;
  member: MemberRefDto;
  date: string;
  done: string | null;
  next: string | null;
  blocked: string | null;
  /** Only the issues the reader may see. */
  issues: DailyUpdateIssueDto[];
  createdAt: string;
  updatedAt: string;
};

export type MyDailyUpdateDto = {
  /** Today in the organization's time zone: the only day that can be written or edited. */
  date: string;
  update: DailyUpdateDto | null;
  canWrite: boolean;
};

export type DailyFeedDto = {
  date: string;
  today: string;
  teams: { id: string; name: string }[];
  team: { id: string; name: string } | null;
  /** Alphabetical by person. Not ranked, and nobody is listed as missing. */
  updates: DailyUpdateDto[];
};
