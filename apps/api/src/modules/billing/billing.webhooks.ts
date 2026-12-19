import type { Prisma } from '@prisma/client';
import type { IncomingHttpHeaders } from 'node:http';
import { env } from '../../config/env';
import { AppError, isUniqueViolation } from '../../lib/errors';
import { logger } from '../../lib/logger';
import { prisma } from '../../lib/prisma';
import { applyEvent } from './billing.events';
import * as repo from './billing.repository';
import { verifySignature } from './billing.signature';
import { getBilling } from './providers';

/** Personal and payment-method details that must not be kept in our own table. */
const REDACTED_KEYS = new Set(['email', 'contact', 'card', 'vpa', 'wallet', 'bank', 'upi', 'acquirer_data']);

export function redactPayload(value: unknown): Prisma.InputJsonValue {
  if (Array.isArray(value)) return value.map(redactPayload);
  if (value !== null && typeof value === 'object') {
    const out: Record<string, Prisma.InputJsonValue> = {};
    for (const [key, inner] of Object.entries(value)) {
      if (!REDACTED_KEYS.has(key)) out[key] = redactPayload(inner);
    }
    return out;
  }
  return (value ?? null) as Prisma.InputJsonValue;
}

const headerValue = (headers: IncomingHttpHeaders, name: string) => {
  const v = headers[name.toLowerCase()];
  return Array.isArray(v) ? v[0] : v;
};

/**
 * The public webhook. In order:
 *  1. No provider configured: 503.
 *  2. Verify the signature over the RAW body in constant time. Missing or wrong: 400, nothing written.
 *  3. Insert the event row first (unique provider + event id). A repeat of a processed event is
 *     acknowledged with 200 and does nothing. A repeat of one that failed before is tried again.
 *  4. Apply it inside one transaction that also sets processed_at. A failure stores the error and
 *     answers 500, so the provider retries.
 */
export async function receive(rawBody: unknown, headers: IncomingHttpHeaders): Promise<{ duplicate: boolean }> {
  const billing = getBilling();
  if (!billing) throw new AppError(503, 'BILLING_NOT_CONFIGURED', 'Billing is not configured');
  const { provider, webhookSecret } = billing;

  if (!Buffer.isBuffer(rawBody) || rawBody.length === 0) {
    throw new AppError(400, 'INVALID_WEBHOOK', 'The request body is missing');
  }
  const raw = rawBody as Buffer;
  if (!verifySignature(raw, headerValue(headers, provider.signatureHeader), webhookSecret)) {
    throw new AppError(400, 'INVALID_SIGNATURE', 'The signature is missing or wrong');
  }

  let body: unknown;
  try {
    body = JSON.parse(raw.toString('utf8'));
  } catch {
    throw new AppError(400, 'INVALID_WEBHOOK', 'The request body is not valid JSON');
  }
  const parsed = provider.parseWebhook(headers, body);
  if (!parsed) throw new AppError(400, 'INVALID_WEBHOOK', 'This is not an event this provider sends');

  let row;
  try {
    row = await repo.insertWebhookEvent({
      provider: provider.name,
      providerEventId: parsed.eventId,
      type: parsed.type.slice(0, 96),
      payload: redactPayload(body),
    });
  } catch (err) {
    if (!isUniqueViolation(err)) throw err;
    const existing = await repo.findWebhookEvent(provider.name, parsed.eventId);
    if (!existing) throw err;
    if (existing.processedAt) return { duplicate: true };
    row = existing; // an earlier attempt failed: process it now
  }

  try {
    const outcome = await prisma.$transaction(async (tx) => {
      // Two deliveries of the same event at the same moment take turns here.
      await repo.lockWebhookEvent(row.id, tx);
      const fresh = await tx.webhookEvent.findUnique({ where: { id: row.id } });
      if (!fresh || fresh.processedAt) return { duplicate: true as const };
      const applied = await applyEvent(tx, parsed, {
        provider: provider.name,
        graceDays: env.BILLING_GRACE_DAYS,
      });
      await repo.markEventProcessed(row.id, new Date(), tx);
      return { duplicate: false as const, ...applied };
    });

    // After the commit: the plan that was replaced stops billing. Best effort and never a failure
    // of the webhook, which is already done.
    if (!outcome.duplicate && outcome.supersededProviderSubscriptionId) {
      await provider
        .cancelSubscription(outcome.supersededProviderSubscriptionId, { atPeriodEnd: false })
        .catch((err: unknown) =>
          logger.error(
            { err: err instanceof Error ? err.message : 'unknown' },
            'Could not cancel the replaced provider subscription',
          ),
        );
    }
    return { duplicate: outcome.duplicate };
  } catch (err) {
    logger.error(
      { eventId: parsed.eventId, type: parsed.type, err: err instanceof Error ? err.message : 'unknown' },
      'Webhook processing failed',
    );
    await repo
      .markEventError(row.id, err instanceof Error ? err.message : 'Unknown error')
      .catch(() => undefined);
    throw new AppError(500, 'WEBHOOK_PROCESSING_FAILED', 'The event could not be processed and will be retried');
  }
}
