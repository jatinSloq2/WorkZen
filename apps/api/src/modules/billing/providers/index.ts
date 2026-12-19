import { env } from '../../../config/env';
import type { BillingProvider } from './types';
import { RazorpayProvider } from './razorpay';

export type ConfiguredBilling = { provider: BillingProvider; webhookSecret: string };

let built: ConfiguredBilling | null | undefined;
let override: ConfiguredBilling | null | undefined;

function build(): ConfiguredBilling | null {
  if (
    env.BILLING_PROVIDER === 'razorpay' &&
    env.RAZORPAY_KEY_ID &&
    env.RAZORPAY_KEY_SECRET &&
    env.BILLING_WEBHOOK_SECRET
  ) {
    return {
      provider: new RazorpayProvider({
        keyId: env.RAZORPAY_KEY_ID,
        keySecret: env.RAZORPAY_KEY_SECRET,
      }),
      webhookSecret: env.BILLING_WEBHOOK_SECRET,
    };
  }
  return null;
}

/** The configured provider, or null when billing is not set up. The app runs on Free either way. */
export function getBilling(): ConfiguredBilling | null {
  if (override !== undefined) return override;
  if (built === undefined) built = build();
  return built;
}

/**
 * Test seam: the tests pass the fake provider, or null for "not configured", and undefined to go
 * back to the environment. Nothing in the app calls this.
 */
export function useBillingForTests(value: ConfiguredBilling | null | undefined) {
  override = value;
}
