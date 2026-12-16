import { z } from 'zod';
import { dateOnlySchema } from './people';

export const TIME_OFF_TYPES = ['vacation', 'sick', 'personal', 'other'] as const;
export type TimeOffType = (typeof TIME_OFF_TYPES)[number];
export const TIME_OFF_TYPE_LABELS: Record<TimeOffType, string> = {
  vacation: 'Vacation',
  sick: 'Sick leave',
  personal: 'Personal',
  other: 'Other',
};

export const TIME_OFF_STATUSES = ['pending', 'approved', 'rejected'] as const;
export type TimeOffStatus = (typeof TIME_OFF_STATUSES)[number];
export const TIME_OFF_STATUS_LABELS: Record<TimeOffStatus, string> = {
  pending: 'Pending',
  approved: 'Approved',
  rejected: 'Rejected',
};

export const MAX_TIME_OFF_DAYS = 366;
export const MAX_TIME_OFF_LIST = 200;

const reasonSchema = z
  .string()
  .trim()
  .max(280, 'Use 280 characters or fewer')
  .transform((v) => (v === '' ? null : v))
  .nullable()
  .optional();

/** Whole days from start to end, both included. Dates are plain "YYYY-MM-DD". */
export function daysInclusive(start: string, end: string): number {
  const ms = new Date(`${end}T00:00:00Z`).getTime() - new Date(`${start}T00:00:00Z`).getTime();
  return Math.round(ms / 86_400_000) + 1;
}

export const requestTimeOffSchema = z
  .object({
    startDate: dateOnlySchema,
    endDate: dateOnlySchema,
    halfDay: z.boolean().default(false),
    type: z.enum(TIME_OFF_TYPES).default('vacation'),
    reason: reasonSchema,
  })
  .superRefine((v, ctx) => {
    if (v.endDate < v.startDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['endDate'],
        message: 'The end date cannot be before the start date',
      });
      return;
    }
    if (daysInclusive(v.startDate, v.endDate) > MAX_TIME_OFF_DAYS) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['endDate'],
        message: `Time off can span at most ${MAX_TIME_OFF_DAYS} days`,
      });
    }
    if (v.halfDay && v.startDate !== v.endDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['halfDay'],
        message: 'A half day must be a single day',
      });
    }
  });

export const decideTimeOffSchema = z.object({
  decision: z.enum(['approved', 'rejected']),
  note: reasonSchema,
});

/** mine: my own entries. review: entries I may decide, not mine. all: everything I may see. */
export const TIME_OFF_SCOPES = ['mine', 'review', 'all'] as const;
export const timeOffListQuerySchema = z.object({
  scope: z.enum(TIME_OFF_SCOPES).default('mine'),
  status: z.enum(TIME_OFF_STATUSES).optional(),
  memberId: z.string().uuid().optional(),
  from: dateOnlySchema.optional(),
  to: dateOnlySchema.optional(),
});

export type RequestTimeOffInput = z.infer<typeof requestTimeOffSchema>;
export type RequestTimeOffForm = z.input<typeof requestTimeOffSchema>;
export type DecideTimeOffInput = z.infer<typeof decideTimeOffSchema>;
export type TimeOffListQuery = z.infer<typeof timeOffListQuerySchema>;

export type TimeOffDto = {
  id: string;
  member: { id: string; name: string };
  startDate: string;
  endDate: string;
  halfDay: boolean;
  type: TimeOffType;
  status: TimeOffStatus;
  reason: string | null;
  approver: { id: string; name: string } | null;
  decidedAt: string | null;
  decisionNote: string | null;
  createdAt: string;
  /** The viewer may approve or reject it now. */
  canDecide: boolean;
  /** The viewer may withdraw it (its owner) or revoke it (an approver). */
  canCancel: boolean;
};
