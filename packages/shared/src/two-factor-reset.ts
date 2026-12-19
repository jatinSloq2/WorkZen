import { z } from 'zod';

// Phase 13B: an owner or admin can start a delayed, cancellable reset of someone's two-factor
// authentication (lost phone, no recovery codes). Two-factor belongs to the PERSON, across every
// workspace, so the reset waits, tells the person by email and can be cancelled by them.

export const TWO_FACTOR_RESET_STATUSES = ['pending', 'cancelled', 'applied'] as const;
export type TwoFactorResetStatus = (typeof TWO_FACTOR_RESET_STATUSES)[number];

/** The default waiting period. The API reads `TWO_FACTOR_RESET_DELAY_HOURS` (minimum 1). */
export const TWO_FACTOR_RESET_DEFAULT_DELAY_HOURS = 48;
export const TWO_FACTOR_RESET_MIN_DELAY_HOURS = 1;

export const cancelTwoFactorResetSchema = z.object({
  token: z.string().trim().min(20, 'This link is not valid').max(200, 'This link is not valid'),
});
export type CancelTwoFactorResetInput = z.infer<typeof cancelTwoFactorResetSchema>;

export type TwoFactorResetDto = {
  id: string;
  memberId: string;
  status: TwoFactorResetStatus;
  requestedBy: { id: string; name: string } | null;
  requestedAt: string;
  /** When the reset takes effect if nobody cancels it. */
  effectiveAt: string;
};

/** What the member row shows: a pending reset, if there is one, and whether the person has 2FA. */
export type TwoFactorResetStateDto = {
  memberId: string;
  twoFactorEnabled: boolean;
  pending: TwoFactorResetDto | null;
  delayHours: number;
};
