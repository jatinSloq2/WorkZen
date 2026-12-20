import { randomUUID } from 'node:crypto';
import {
  IMPORT_BATCH_SIZE,
  IMPORT_HEARTBEAT_STALE_MS,
  IMPORT_MAX_BYTES,
  IMPORT_RESULT_KEEP_DAYS,
  OUTBOX_IMPORT_FINISHED,
  can,
  defaultImportOptions,
  fold,
  importMappingSchema,
  importOptionsSchema,
  planStatus,
  scopeFor,
  validateImport,
  type CsvDelimiterName,
  type ImportFinishedEvent,
  type ImportMapping,
  type ImportOptions,
  type ImportRefs,
  type ImportRowProblemsDto,
  type ResolvedImportRow,
} from '@work/shared';
import { relayOutboxEvent } from '../../jobs/outbox';
import { readCsv } from '../../lib/csv-file';
import { csvRow } from '../../lib/csv';
import { AppError } from '../../lib/errors';
import { logger } from '../../lib/logger';
import { prisma } from '../../lib/prisma';
import { isOrgSuspended } from '../../lib/suspension';
import { getStorage } from '../../lib/storage';
import type { OrgContext } from '../../middleware/organization';
import * as audit from '../audit/audit.service';
import * as customFields from '../custom-fields/custom-fields.service';
import { createIssueWithin } from '../issues/issues.create';
import { applyTransition, loadForEdit, toDate } from '../issues/issues.service';
import * as labelsService from '../labels/labels.service';
import * as projectsRepo from '../projects/projects.repository';
import { gatherRefs } from './csv-import.references';
import * as runRepo from './csv-import.run.repository';

/**
 * Phase 12B-2b. The import worker's logic. `runImport` claims one job and works through its rows.
 *
 * Every rule the preview checked is checked again by running the SAME function (`validateImport`,
 * packages/shared) on the stored file with fresh `ImportRefs` before each batch, so a person, label,
 * field or status that changed since the preview is seen. Nothing here copies those rules.
 * Issues are written only by `createIssueWithin`, one transaction per row. The row's state is saved
 * in that same transaction, so a row that has an issue is never created again.
 */

class LostClaim extends Error {}
class Canceled extends Error {}
/** The workspace was suspended. The job goes back to the queue, untouched, and resumes after reactivation. */
class Suspended extends Error {}
class RowTaken extends Error {}
/** The job cannot go on and will not fix itself. The reason is shown to the person (no file contents). */
class Fatal extends Error {}

export type RunHooks = {
  batchSize?: number;
  /** Called after each row. Tests make it throw to simulate a worker that dies. */
  afterRow?: (rowsDone: number) => void | Promise<void>;
  /** Called after a row's issue is saved and before its status is walked. Tests change the rules here. */
  beforeWalk?: (row: number) => void | Promise<void>;
};
export type RunStats = {
  result: 'done' | 'canceled' | 'failed' | 'skipped' | 'lost' | 'paused';
  batches: number;
  progressWrites: number;
  maxBatchRows: number;
  rowsProcessed: number;
};

const DAY = 86_400_000;
const HEARTBEAT_EVERY_MS = 30_000;
const DEFAULT_LABEL_COLOR = '#94A3B8';
/** The check for new labels in a row only matters in this state. */
const cut = (text: string, max = 480) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

type Env = {
  job: runRepo.RunJobRow;
  token: string;
  ctx: OrgContext;
  options: ImportOptions;
  mapping: ImportMapping;
  refs: ImportRefs;
  project: { id: string; key: string; name: string };
  memberNames: Map<string, string>;
  states: Map<number, { state: string; issueId: string | null }>;
  labelCache: Map<string, string | null>;
  lastBeat: number;
  hooks: RunHooks;
};

// ---------- Claim ----------

async function claim(jobId: string, now: Date): Promise<{ job: runRepo.RunJobRow; token: string } | null> {
  const job = await runRepo.findJobById(jobId);
  if (!job) return null;
  if (await isOrgSuspended(job.organizationId)) return null; // waits in the queue, not failed
  const token = randomUUID();
  if (job.status === 'queued') {
    if ((await runRepo.claimQueued(job.id, token, now)) !== 1) return null;
  } else if (job.status === 'running') {
    const staleBefore = new Date(now.getTime() - IMPORT_HEARTBEAT_STALE_MS);
    if ((await runRepo.claimStale(job.id, job.claimToken, token, now, staleBefore)) !== 1) return null;
  } else {
    return null;
  }
  const fresh = await runRepo.findJobById(jobId);
  return fresh ? { job: fresh, token } : null;
}

// ---------- Who is importing, and may they still ----------

async function importerContext(job: runRepo.RunJobRow): Promise<OrgContext> {
  if (!job.confirmedById) throw new Fatal('The person who started this import is no longer in the workspace');
  const found = await prisma.organizationMember.findFirst({
    where: { id: job.confirmedById, organizationId: job.organizationId },
    include: { user: true, organization: true },
  });
  if (!found) throw new Fatal('The person who started this import is no longer in the workspace');
  const { user, organization, ...membership } = found;
  return { user, organization, membership };
}

/** Everything createIssueWithin does not check, read again before every batch. */
async function guard(job: runRepo.RunJobRow) {
  const ctx = await importerContext(job);
  const project = await prisma.project.findFirst({ where: { id: job.projectId, organizationId: job.organizationId } });
  if (!project) throw new Fatal('The project no longer exists');
  if (project.archivedAt) throw new Fatal('The project was archived while the import was running');
  const scope = scopeFor(ctx.membership.role, 'import.manage');
  const runs = project.ownerId === ctx.membership.id || project.managerId === ctx.membership.id;
  if (!(scope === 'all' || (scope === 'own' && runs))) {
    throw new Fatal('The person who started this import no longer has permission to import into this project');
  }
  const visible = await projectsRepo.findVisible(
    ctx.organization.id,
    project.id,
    projectsRepo.visibleProjects(ctx.membership.role, ctx.membership.id),
  );
  if (!visible) throw new Fatal('The person who started this import can no longer open this project');
  return { ctx, project };
}

// ---------- Cancel, claim and heartbeat, checked between rows ----------

async function checkpoint(env: Env, now = Date.now()) {
  const cur = await runRepo.readClaim(env.job.id);
  if (!cur || cur.claimToken !== env.token || cur.status !== 'running') throw new LostClaim();
  if (cur.cancelRequestedAt) throw new Canceled();
  if (now - env.lastBeat >= HEARTBEAT_EVERY_MS) {
    env.lastBeat = now;
    const t = await runRepo.tallies(env.job.id);
    if ((await runRepo.writeProgress(env.job.id, env.token, t, new Date(now))) !== 1) throw new LostClaim();
  }
}

// ---------- Order: parents before children ----------

export function processingOrder(resolved: ResolvedImportRow[]): number[] {
  const byRow = new Map(resolved.map((r) => [r.row, r]));
  const levels = new Map<number, number>();
  const levelOf = (row: number, depth = 0): number => {
    const known = levels.get(row);
    if (known !== undefined) return known;
    const r = byRow.get(row);
    const level = !r || r.parent?.kind !== 'row' || depth > 10 ? 0 : levelOf(r.parent.row, depth + 1) + 1;
    levels.set(row, level);
    return level;
  };
  return [...resolved].sort((a, b) => levelOf(a.row) - levelOf(b.row) || a.row - b.row).map((r) => r.row);
}

// ---------- One row ----------

async function ensureLabel(env: Env, name: string): Promise<string | null> {
  const key = fold(name);
  if (env.labelCache.has(key)) return env.labelCache.get(key) ?? null;
  const organizationId = env.ctx.organization.id;
  const find = () => prisma.label.findFirst({ where: { organizationId, name }, select: { id: true } });
  let id = (await find())?.id ?? null;
  if (!id && env.options.createMissingLabels && can(env.ctx.membership.role, 'labels.manage')) {
    try {
      id = (await labelsService.create(env.ctx, { name, color: DEFAULT_LABEL_COLOR })).id;
    } catch (err) {
      if (!(err instanceof AppError)) throw err;
      // Another row or person made it first (a unique-name 409), or the workspace is full.
      id = (await find())?.id ?? null;
    }
  }
  env.labelCache.set(key, id);
  return id;
}

async function walk(env: Env, rowNumber: number, issueId: string, remaining: string[], warnings: string[]) {
  const names = new Map(env.refs.statuses.map((s) => [s.id, s.name]));
  const left = [...remaining];
  while (left.length > 0) {
    const stepId = left[0]!;
    try {
      const row = await loadForEdit(env.ctx, issueId);
      await applyTransition(env.ctx, row, stepId);
    } catch (err) {
      if (!(err instanceof AppError)) throw err;
      const now = await prisma.issue.findUnique({
        where: { id: issueId },
        select: { status: { select: { name: true } } },
      });
      warnings.push(
        cut(
          `Could not move the issue to ${names.get(stepId) ?? 'the next status'}: ${err.message}. It stays in ${now?.status.name ?? 'its current status'}`,
          400,
        ),
      );
      left.length = 0;
      break;
    }
    left.shift();
    await runRepo.setWalk(env.job.id, rowNumber, left);
  }
  await runRepo.setWalk(env.job.id, rowNumber, left, warnings);
}

const INFO_ONLY = new Set(['STATUS_VIA_STEPS']);

async function processRow(env: Env, r: ResolvedImportRow, problems: ImportRowProblemsDto | undefined) {
  const jobId = env.job.id;
  const warnings = (problems?.problems ?? [])
    .filter((p) => p.severity === 'warning' && !INFO_ONLY.has(p.code))
    .map((p) => p.message);
  const fail = async (text: string) => {
    await runRepo.markRow(jobId, r.row, { state: 'failed', errorText: text, warnings });
    env.states.set(r.row, { state: 'failed', issueId: null });
  };
  const skip = async (text: string) => {
    await runRepo.markRow(jobId, r.row, { state: 'skipped', errorText: text, warnings });
    env.states.set(r.row, { state: 'skipped', issueId: null });
  };

  if (r.hasErrors) {
    const errors = (problems?.problems ?? []).filter((p) => p.severity === 'error').map((p) => p.message);
    return fail(errors.join('; ') || 'The row has a problem');
  }

  let parentId: string | null = null;
  if (r.parent?.kind === 'row') {
    const parent = env.states.get(r.parent.row);
    if (!parent || parent.state !== 'created' || !parent.issueId) return skip('parent failed');
    parentId = parent.issueId;
  } else if (r.parent?.kind === 'issue') {
    parentId = r.parent.issueId;
  }

  const typeId = r.typeId ?? env.refs.types[0]?.id ?? null;
  if (!typeId) return fail('The workspace has no issue type');

  const labelIds = [...r.labelIds];
  for (const name of r.newLabelNames) {
    const id = await ensureLabel(env, name);
    if (id) labelIds.push(id);
    else warnings.push(`The label “${name}” does not exist and was not created`);
  }

  let prepared: customFields.PreparedValues;
  try {
    const raw = Object.fromEntries(r.customFields.map((f) => [f.fieldId, f.value]));
    prepared = await customFields.prepare(env.ctx, env.project.id, raw as Parameters<typeof customFields.prepare>[2]);
    customFields.assertRequiredOnCreate(prepared);
  } catch (err) {
    if (err instanceof AppError) return fail(err.message);
    throw err;
  }

  // The issue starts in Backlog or To Do. Any other status is walked to after the commit.
  const target = r.statusId ? env.refs.statuses.find((s) => s.id === r.statusId) : undefined;
  const plan = target ? planStatus(target, env.refs) : null;
  const startId = plan ? plan.start.id : env.refs.statuses[0]!.id;
  const remaining = plan ? plan.steps.map((s) => s.id) : [];

  const actor = { userId: env.ctx.user.id, memberId: env.ctx.membership.id };
  const reporterId = r.reporterId ?? actor.memberId;
  const assignee = r.assigneeId ? { id: r.assigneeId, user: { name: env.memberNames.get(r.assigneeId) ?? '' } } : null;

  let created: { id: string; outboxIds: string[] };
  try {
    created = await prisma.$transaction(async (tx) => {
      // Takes the row's lock. If it is no longer pending, someone else did it: roll back.
      const taken = await tx.importRow.updateMany({
        where: { jobId, rowNumber: r.row, state: 'pending' },
        data: { processedAt: new Date() },
      });
      if (taken.count !== 1) throw new RowTaken();
      const issue = await createIssueWithin(tx, {
        organizationId: env.ctx.organization.id,
        actor,
        project: env.project,
        typeId,
        statusId: startId,
        parentId,
        title: r.title,
        description: r.description,
        priority: r.priority,
        startDate: toDate(r.startDate),
        dueDate: toDate(r.dueDate),
        estimateHours: r.estimateHours,
        assignee,
        reviewerId: null,
        labelIds,
        customValues: prepared,
        source: { import: jobId },
      });
      // createIssueWithin makes the actor the reporter. The file's reporter wins, and the actor
      // stays the importer in the history, the audit entry and the assignment event.
      if (reporterId !== actor.memberId) {
        await tx.issue.update({ where: { id: issue.id }, data: { reporterId } });
      }
      await tx.importRow.update({
        where: { jobId_rowNumber: { jobId, rowNumber: r.row } },
        data: {
          state: 'created',
          issueId: issue.id,
          warned: warnings.length > 0,
          warnings: warnings.length > 0 ? warnings : undefined,
          walkRemaining: remaining.length > 0 ? remaining : undefined,
          errorText: null,
        },
      });
      return { id: issue.id, outboxIds: issue.outboxIds };
    });
  } catch (err) {
    if (err instanceof RowTaken) return;
    if (err instanceof AppError) return fail(err.message);
    // A database error on one row must not stop the rest. Counts only in the log.
    logger.warn({ importJobId: jobId, row: r.row, code: (err as { code?: string }).code }, 'Import row failed');
    return fail('The row could not be saved because of an unexpected error');
  }
  env.states.set(r.row, { state: 'created', issueId: created.id });
  for (const id of created.outboxIds) await relayOutboxEvent(id);
  if (remaining.length > 0) {
    await env.hooks.beforeWalk?.(r.row);
    await walk(env, r.row, created.id, remaining, warnings);
  }
}

// ---------- The whole job ----------

const parseJson = <T>(value: unknown, parse: (v: unknown) => T | null): T | null => {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') {
    try {
      return parse(JSON.parse(value));
    } catch {
      return null;
    }
  }
  return parse(value);
};

export async function runImport(jobId: string, hooks: RunHooks = {}): Promise<RunStats> {
  const stats: RunStats = { result: 'skipped', batches: 0, progressWrites: 0, maxBatchRows: 0, rowsProcessed: 0 };
  const claimed = await claim(jobId, new Date());
  if (!claimed) return stats;
  const { job, token } = claimed;
  const batchSize = hooks.batchSize ?? IMPORT_BATCH_SIZE;
  let read: ReturnType<typeof readCsv> | null = null;

  try {
    const mapping = parseJson(job.mapping, (v) => {
      const p = importMappingSchema.safeParse(v);
      return p.success ? p.data : null;
    });
    if (!mapping) throw new Fatal('The saved mapping can no longer be read');
    const options =
      parseJson(job.options, (v) => {
        const p = importOptionsSchema.safeParse(v);
        return p.success ? p.data : null;
      }) ?? defaultImportOptions();
    if (!job.storageKey) throw new Fatal('The uploaded file is no longer available');

    // The file is read and parsed here, before any row is written, and never inside a transaction.
    let bytes: Buffer;
    try {
      bytes = await getStorage().get(job.storageKey, IMPORT_MAX_BYTES);
    } catch {
      throw new Fatal('The uploaded file is no longer available');
    }
    read = readCsv(bytes, { delimiter: job.delimiter as CsvDelimiterName, collectRows: true });
    await runRepo.seedRows(job.organizationId, job.id, read.rows.length);

    const first = await guard(job);
    const env: Env = {
      job,
      token,
      ctx: first.ctx,
      options,
      mapping,
      refs: undefined as unknown as ImportRefs,
      project: { id: first.project.id, key: first.project.key, name: first.project.name },
      memberNames: new Map(),
      states: new Map(),
      labelCache: new Map(),
      lastBeat: Date.now(),
      hooks,
    };

    for (;;) {
      await checkpoint(env);
      // Checked once per batch: a suspended workspace creates no more issues.
      if (await isOrgSuspended(job.organizationId)) throw new Suspended();
      // Fresh look at the workspace for every batch: people, roles, labels, fields, statuses.
      const g = await guard(job);
      env.ctx = g.ctx;
      const brief = {
        id: g.project.id,
        visibility: g.project.visibility,
        ownerId: g.project.ownerId,
        managerId: g.project.managerId,
        reviewRequired: g.project.reviewRequired,
        testingRequired: g.project.testingRequired,
        allowDoneWithOpenChildren: g.project.allowDoneWithOpenChildren,
      };
      const refs = await gatherRefs(env.ctx, brief, read.rows, mapping, options);
      const validation = validateImport({ headers: read.headers, rows: read.rows, mapping, options, refs });
      const mappingErrors = validation.summary.mappingProblems.filter((p) => p.severity === 'error');
      if (mappingErrors.length > 0) {
        throw new Fatal(cut(`The mapping no longer fits the workspace: ${mappingErrors[0]!.message}`));
      }

      const rows = await runRepo.rowStates(job.id);
      env.states = new Map(rows.map((x) => [x.rowNumber, { state: x.state, issueId: x.issueId }]));
      const resolvedByRow = new Map(validation.resolved.map((r) => [r.row, r]));

      // Rows with no values at all are not rows of the import.
      const empties = rows.filter((x) => x.state === 'pending' && !resolvedByRow.has(x.rowNumber)).map((x) => x.rowNumber);
      if (empties.length > 0) {
        await prisma.importRow.updateMany({
          where: { jobId: job.id, rowNumber: { in: empties }, state: 'pending' },
          data: { state: 'empty', processedAt: new Date() },
        });
        for (const n of empties) env.states.set(n, { state: 'empty', issueId: null });
      }

      // Children this job already put under an existing parent are in the live count: take them
      // out, because the validator counts the file's own rows itself.
      const madeUnder = new Map<string, number>();
      for (const r of validation.resolved) {
        if (r.parent?.kind === 'issue' && env.states.get(r.row)?.state === 'created') {
          madeUnder.set(r.parent.issueId, (madeUnder.get(r.parent.issueId) ?? 0) + 1);
        }
      }
      if (madeUnder.size > 0) {
        for (const p of refs.existingParents.values()) p.children = Math.max(0, p.children - (madeUnder.get(p.id) ?? 0));
        const again = validateImport({ headers: read.headers, rows: read.rows, mapping, options, refs });
        validation.resolved = again.resolved;
        validation.problemRows = again.problemRows;
        resolvedByRow.clear();
        for (const r of again.resolved) resolvedByRow.set(r.row, r);
      }
      env.refs = refs;
      env.memberNames = new Map([...refs.members.values()].map((m) => [m.id, m.name]));
      const problemsByRow = new Map(validation.problemRows.map((p) => [p.row, p]));

      // Statuses still to be walked to (an earlier pass stopped after the issue was created).
      const walkers = rows.filter(
        (x) => x.state === 'created' && x.issueId && Array.isArray(x.walkRemaining) && x.walkRemaining.length > 0,
      );
      const order = processingOrder(validation.resolved);
      const pending = order.filter((n) => env.states.get(n)?.state === 'pending').slice(0, batchSize);
      if (walkers.length === 0 && pending.length === 0) break;

      stats.batches += 1;
      stats.maxBatchRows = Math.max(stats.maxBatchRows, pending.length + walkers.length);
      for (const w of walkers) {
        await checkpoint(env);
        const stored = await prisma.importRow.findUnique({
          where: { jobId_rowNumber: { jobId: job.id, rowNumber: w.rowNumber } },
          select: { warnings: true },
        });
        const warnings = Array.isArray(stored?.warnings) ? (stored!.warnings as string[]) : [];
        await walk(env, w.rowNumber, w.issueId!, w.walkRemaining as string[], warnings);
      }
      for (const n of pending) {
        await checkpoint(env);
        await processRow(env, resolvedByRow.get(n)!, problemsByRow.get(n));
        stats.rowsProcessed += 1;
        await hooks.afterRow?.(stats.rowsProcessed);
      }

      // Progress: once per batch, exact counts read back from the rows.
      const t = await runRepo.tallies(job.id);
      if ((await runRepo.writeProgress(job.id, token, t, new Date())) !== 1) throw new LostClaim();
      env.lastBeat = Date.now();
      stats.progressWrites += 1;
    }
    await finalize(job, token, 'done', null, read);
    stats.result = 'done';
    return stats;
  } catch (err) {
    if (err instanceof LostClaim) return { ...stats, result: 'lost' };
    if (err instanceof Suspended) {
      await runRepo.releaseClaim(job.id, token);
      return { ...stats, result: 'paused' };
    }
    if (err instanceof Canceled) {
      await finalize(job, token, 'canceled', null, read);
      return { ...stats, result: 'canceled' };
    }
    if (err instanceof Fatal) {
      await finalize(job, token, 'failed', err.message, read);
      return { ...stats, result: 'failed' };
    }
    if ((err as Error)?.name === 'SimulatedCrash') throw err;
    logger.error({ importJobId: job.id, err: (err as Error).message }, 'Import stopped');
    await finalize(
      job,
      token,
      'failed',
      'The import stopped because of an unexpected error. Rows that were created were kept',
      read,
    );
    return { ...stats, result: 'failed' };
  }
}

// ---------- The end of a job ----------

async function buildReport(
  job: runRepo.RunJobRow,
  read: { headers: string[]; rows: string[][] },
): Promise<{ key: string; count: number } | null> {
  const parts: string[] = [
    csvRow(['Row', 'Result', 'Problem', ...read.headers.map((h, i) => h.trim() || `Column ${i + 1}`)]),
  ];
  let after = 0;
  let count = 0;
  for (;;) {
    const page = await runRepo.reportRows(job.id, after, 500);
    if (page.length === 0) break;
    for (const r of page) {
      const warnings = Array.isArray(r.warnings) ? (r.warnings as string[]) : [];
      const result = r.state === 'failed' ? 'Failed' : r.state === 'skipped' ? 'Skipped' : 'Warning';
      const problem = [r.errorText, ...warnings].filter(Boolean).join(' | ');
      parts.push(csvRow([r.rowNumber, result, problem, ...(read.rows[r.rowNumber - 2] ?? [])]));
      count += 1;
    }
    after = page[page.length - 1]!.rowNumber;
  }
  if (count === 0) return null;
  const key = `orgs/${job.organizationId}/import-reports/${job.id}`;
  await getStorage().put(key, Buffer.from(`\ufeff${parts.join('')}`, 'utf8'), 'text/csv');
  return { key, count };
}

async function finalize(
  job: runRepo.RunJobRow,
  token: string,
  kind: 'done' | 'canceled' | 'failed',
  reason: string | null,
  parsed: { headers: string[]; rows: string[][] } | null,
) {
  const t = await runRepo.tallies(job.id);
  const attention = await prisma.importRow.count({ where: { jobId: job.id, state: { in: ['failed', 'skipped'] } } });
  const outcome: ImportFinishedEvent['outcome'] =
    kind === 'done' ? (attention > 0 ? 'completed_with_errors' : 'completed') : kind;

  // The report is built and stored with no transaction open.
  let report: { key: string; count: number } | null = null;
  try {
    let source = parsed;
    if (!source && job.storageKey) {
      const bytes = await getStorage().get(job.storageKey, IMPORT_MAX_BYTES);
      source = readCsv(bytes, { delimiter: job.delimiter as CsvDelimiterName, collectRows: true });
    }
    if (source) report = await buildReport(job, source);
  } catch (err) {
    logger.warn({ importJobId: job.id, err: (err as Error).message }, 'Could not build the import report');
  }

  const now = new Date();
  const eventId = await prisma.$transaction(async (tx) => {
    const changed = await tx.importJob.updateMany({
      where: { id: job.id, status: 'running', claimToken: token },
      data: {
        status: outcome,
        finishedAt: now,
        failureReason: reason ? reason.slice(0, 500) : null,
        processedCount: t.processed,
        createdCount: t.created,
        skippedCount: t.skipped,
        failedCount: t.failed,
        warnedCount: t.warned,
        reportStorageKey: report?.key ?? null,
        reportRowCount: report?.count ?? 0,
        claimToken: null,
        expiresAt: new Date(now.getTime() + (IMPORT_RESULT_KEEP_DAYS + 1) * DAY),
      },
    });
    if (changed.count !== 1) return null;
    if (outcome !== 'canceled') {
      // The canceled request was audited when it was made, by the person who made it.
      await audit.record(tx, {
        organizationId: job.organizationId,
        actorId: null,
        action: outcome === 'failed' ? 'import.failed' : 'import.completed',
        resourceType: 'import_job',
        resourceId: job.id,
        metadata: {
          projectId: job.projectId,
          outcome,
          rows: job.rowCount,
          created: t.created,
          skipped: t.skipped,
          failed: t.failed,
          warned: t.warned,
        },
      });
    }
    const payload: ImportFinishedEvent = {
      organizationId: job.organizationId,
      importJobId: job.id,
      actorId: null,
      outcome,
      created: t.created,
      failed: t.failed,
    };
    const event = await tx.outboxEvent.create({
      data: { organizationId: job.organizationId, type: OUTBOX_IMPORT_FINISHED, payload },
      select: { id: true },
    });
    return event.id;
  });
  if (!eventId) {
    // Someone else ended it (a takeover). The report we stored is not referenced: remove it.
    if (report) await getStorage().remove(report.key).catch(() => undefined);
    return;
  }
  await relayOutboxEvent(eventId);
}

/** A queued job that was canceled before any worker took it. Audit only; the status was already written. */
export async function recordCancel(
  organizationId: string,
  jobId: string,
  userId: string,
  stage: 'queued' | 'running',
) {
  await prisma.$transaction((tx) =>
    audit.record(tx, {
      organizationId,
      actorId: userId,
      action: 'import.canceled',
      resourceType: 'import_job',
      resourceId: jobId,
      metadata: { stage },
    }),
  );
}

