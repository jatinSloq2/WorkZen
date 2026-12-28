import { z } from 'zod';

export const SLACK_EVENTS = [
  'blocker_raised',
  'review_requested',
  'review_decided',
  'done',
  'assigned',
] as const;
export type SlackEvent = (typeof SLACK_EVENTS)[number];

export const connectSchema = z
  .object({ code: z.string().min(1).max(200), state: z.string().min(1).max(500) })
  .strict();
export const linkSchema = z
  .object({
    channelId: z.string().regex(/^[A-Z0-9]{1,32}$/),
    events: z.array(z.enum(SLACK_EVENTS)).min(1).transform((e) => [...new Set(e)]),
  })
  .strict();

export const readEvents = (value: unknown): string[] =>
  (typeof value === 'string' ? JSON.parse(value) : value) as string[];
