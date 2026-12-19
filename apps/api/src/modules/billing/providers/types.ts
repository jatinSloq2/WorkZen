import type { IncomingHttpHeaders } from 'node:http';

/**
 * The only way the rest of the app talks to a payment provider. Everything the provider sends
 * back is turned into these plain types, so the billing code never sees a provider's own shapes.
 * Amounts are whole paise.
 */

export type CustomerInput = {
  organizationId: string;
  organizationName: string;
  contactName: string;
  contactEmail: string;
};

export type CheckoutInput = {
  organizationId: string;
  customerId: string;
  plan: {
    code: string;
    name: string;
    monthlyPricePaise: number;
    /** The provider's own id for this plan, from plans.provider_plan_ids. */
    providerPlanId: string | null;
  };
};

export type CheckoutResult = {
  providerSubscriptionId: string;
  /** Where the owner goes to authorise payment. */
  checkoutUrl: string;
};

export type ProviderSubscriptionState = {
  providerSubscriptionId: string;
  status: 'pending' | 'active' | 'past_due' | 'canceled';
  currentPeriodStart: Date | null;
  currentPeriodEnd: Date | null;
};

/** What a webhook means, in the app's own words. */
export type NormalizedEvent =
  | {
      kind: 'payment_succeeded';
      providerSubscriptionId: string;
      paymentId: string;
      amountPaise: number;
      currency: string;
      invoiceRef: string | null;
      paidAt: Date;
      periodStart: Date | null;
      periodEnd: Date | null;
    }
  | {
      kind: 'payment_failed';
      providerSubscriptionId: string;
      paymentId: string | null;
      amountPaise: number | null;
      currency: string;
      failureReason: string | null;
    }
  | {
      kind: 'subscription_updated';
      providerSubscriptionId: string;
      status: 'pending' | 'active' | 'past_due' | 'canceled';
      periodStart: Date | null;
      periodEnd: Date | null;
    }
  | { kind: 'subscription_cancelled'; providerSubscriptionId: string; endedAt: Date | null }
  | { kind: 'ignored' };

export type ParsedWebhook = {
  /** Unique per event. The idempotency key. */
  eventId: string;
  /** The provider's own event name, kept for the log. */
  type: string;
  /** When the provider says it happened. Used to ignore events that arrive out of order. */
  occurredAt: Date;
  event: NormalizedEvent;
};

export interface BillingProvider {
  readonly name: 'razorpay' | 'fake';
  /** The header that carries the HMAC SHA-256 hex signature of the raw request body. */
  readonly signatureHeader: string;
  createCustomer(input: CustomerInput): Promise<{ customerId: string }>;
  /** Starts a subscription and returns where the owner pays. Nothing is charged by this call. */
  createSubscription(input: CheckoutInput): Promise<CheckoutResult>;
  cancelSubscription(providerSubscriptionId: string, options: { atPeriodEnd: boolean }): Promise<void>;
  /** Undoes a scheduled cancellation. A provider that cannot do this throws a 409 AppError. */
  resumeSubscription(providerSubscriptionId: string): Promise<void>;
  fetchSubscription(providerSubscriptionId: string): Promise<ProviderSubscriptionState>;
  /**
   * Reads a webhook body that has ALREADY passed signature verification.
   * Returns null when the body is not an event this provider could have sent.
   */
  parseWebhook(headers: IncomingHttpHeaders, body: unknown): ParsedWebhook | null;
}
