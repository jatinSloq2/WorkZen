import type { BulkResultDto } from '@work/shared';
import { ApiError } from '@/lib/api-client';

/**
 * Moves back (review or testing sends work back, a finished issue is reopened) need a reason. The
 * server answers 422 REASON_REQUIRED; the screens answer by asking for one and trying again. This
 * file holds that logic without any React, so the board, the issue page, the palette and the
 * bulk bar share it and it can be tested on its own.
 */

export const REASON_REQUIRED = 'REASON_REQUIRED';

export const isReasonRequired = (err: unknown) =>
  err instanceof ApiError && err.code === REASON_REQUIRED;

/** The person closed the reason dialog without giving one. Nothing was changed. */
export class ReasonCancelled extends Error {
  constructor() {
    super('Cancelled');
    this.name = 'ReasonCancelled';
  }
}

/** Asks for a reason. Resolves with the text, or null when the dialog is cancelled. */
export type AskReason = (prompt: { message: string; count?: number }) => Promise<string | null>;

/**
 * Runs `send`. When the server wants a reason, asks for one and runs `send` again with it.
 * Throws ReasonCancelled if the person cancels, or whatever error the server gives the second time.
 */
export async function runWithReason<T>(
  send: (reason?: string) => Promise<T>,
  ask: AskReason,
): Promise<T> {
  try {
    return await send();
  } catch (err) {
    if (!isReasonRequired(err)) throw err;
    const reason = await ask({ message: (err as ApiError).message });
    if (reason === null) throw new ReasonCancelled();
    return send(reason);
  }
}

export const messageOf = (err: unknown, fallback = 'Could not change the status') =>
  err instanceof ApiError || err instanceof Error ? err.message : fallback;

/** Ids of the issues a bulk status change refused only because a reason was missing. */
export const needingReason = (result: BulkResultDto) =>
  result.results.filter((r) => r.code === REASON_REQUIRED).map((r) => r.issueId);

/** The second pass replaces the refusals of the first for the issues it retried. */
export function mergeBulkResults(first: BulkResultDto, second: BulkResultDto): BulkResultDto {
  const retried = new Map(second.results.map((r) => [r.issueId, r]));
  const results = first.results.map((r) => retried.get(r.issueId) ?? r);
  const summary = { done: 0, refused: 0, failed: 0 };
  for (const r of results) summary[r.outcome] += 1;
  return { ...first, results, summary };
}
