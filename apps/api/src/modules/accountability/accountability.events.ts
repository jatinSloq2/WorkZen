import type { Prisma } from '@prisma/client';
import type { AccountabilityEvent } from '@work/shared';
import * as workflowsRepo from '../workflows/workflows.repository';

type Db = Prisma.TransactionClient;

/**
 * Writes one Phase 9 outbox event. Call it with the transaction client of the change it announces,
 * so the change and the event commit or fail together. Returns the event id: hand it to
 * `relayOutboxEvent` AFTER the commit. The payload shape is the contract in
 * packages/shared/src/accountability.ts, shared with the notifications work.
 */
export async function emit(db: Db, organizationId: string, event: AccountabilityEvent) {
  const row = await workflowsRepo.createOutboxEvent(
    { organizationId, type: event.type, payload: event.payload as unknown as Prisma.InputJsonValue },
    db,
  );
  return row.id;
}
