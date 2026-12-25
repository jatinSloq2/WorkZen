import { createWriteStream, createReadStream } from 'node:fs';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import archiver from 'archiver';
import { Queue, Worker } from 'bullmq';
import {
  DATA_EXPORT_BATCH_SIZE,
  DATA_EXPORT_QUEUE,
  DATA_EXPORT_STUCK_MINUTES,
  EXPORT_CSV_FILES,
  OUTBOX_DATA_EXPORT_FAILED,
  buildExportReadme,
  exportExpiry,
  issueKey,
  type DataExportFailedEvent,
} from '@work/shared';
import { csvRow } from '../lib/csv';
import { logger } from '../lib/logger';
import { prisma } from '../lib/prisma';
import { createRedis } from '../lib/redis';
import { getStorage } from '../lib/storage';
import * as audit from '../modules/audit/audit.service';
import { enqueueDataExport } from './queues';
import { relayOutboxEvent } from './outbox';

/**
 * Phase 12B-3: builds the owner's data export and cleans up after it. Lives in its own file and
 * its own queue (`data-export`), so it shares nothing with the other worker jobs.
 *
 * `runDataExport` writes ONE ZIP of CSV and JSON files for ONE workspace. Every query is scoped by
 * the export's `organization_id`, names the columns it reads (never `include` or a whole row, so a
 * password hash, session, token or secret cannot slip in when a column is added), and reads rows a
 * batch at a time by keyset (id). The ZIP is streamed to a temporary file and from there to private
 * storage; nothing is built in memory. Private projects are included because the owner sees
 * everything, and the audit entries say so. Attachments are NOT included in this version.
 *
 * `purgeDataExports` runs on a timer: it fails exports stuck for over an hour (freeing the
 * one-at-a-time slot), re-queues exports that were never picked up, and deletes ZIPs 7 days after
 * they were built.
 */

const PURGE_EVERY_MS = 10 * 60 * 1000;
/** A queued export nobody picked up after this long is handed to the queue again. */
const REQUEUE_AFTER_MS = 2 * 60 * 1000;

/** A failure whose message is safe to show the owner. Anything else is logged, not stored. */
export class ExportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ExportError';
  }
}

type Rows = Record<string, unknown>[];
type Source = AsyncIterable<Rows>;
type Ctx = {
  organizationId: string;
  /** user id -> member id, for columns that store the user (review requests). */
  memberOfUser: Map<string, string>;
};

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : '');
const day = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : '');
const key = (p: { key: string }, number: number) => issueKey(p.key, number);
const keyOf = (i: { number: number; project: { key: string } } | null | undefined) =>
  i ? key(i.project, i.number) : '';

/**
 * Reads a table a batch at a time: `read(after, take)` returns up to `take` rows with an id greater
 * than `after`, oldest id first. Never holds more than one batch.
 */
async function* batches<T extends { id: string }>(
  read: (after: string | null, take: number) => Promise<T[]>,
): AsyncGenerator<T[]> {
  let after: string | null = null;
  for (;;) {
    const rows = await read(after, DATA_EXPORT_BATCH_SIZE);
    if (rows.length === 0) return;
    yield rows;
    if (rows.length < DATA_EXPORT_BATCH_SIZE) return;
    after = rows[rows.length - 1]!.id;
  }
}

const cursor = (after: string | null) => (after ? { id: { gt: after } } : {});

/** One source per CSV file, by file name. Each yields batches of rows keyed by column name. */
const SOURCES: Record<string, (c: Ctx) => Source> = {
  'members.csv': (c) =>
    mapBatches(
      batches((after, take) =>
        prisma.organizationMember.findMany({
          where: { organizationId: c.organizationId, ...cursor(after) },
          orderBy: { id: 'asc' },
          take,
          select: {
            id: true,
            role: true,
            joinedAt: true,
            user: { select: { name: true, email: true } },
            profile: {
              select: {
                designation: true,
                reportingManagerId: true,
                department: { select: { name: true } },
              },
            },
          },
        }),
      ),
      (m) => ({
        member_id: m.id,
        name: m.user.name,
        email: m.user.email,
        role: m.role,
        joined_at: iso(m.joinedAt),
        designation: m.profile?.designation ?? '',
        department: m.profile?.department?.name ?? '',
        reports_to_member_id: m.profile?.reportingManagerId ?? '',
      }),
    ),

  'departments.csv': (c) =>
    mapBatches(
      batches((after, take) =>
        prisma.department.findMany({
          where: { organizationId: c.organizationId, ...cursor(after) },
          orderBy: { id: 'asc' },
          take,
          select: { id: true, name: true, description: true, createdAt: true },
        }),
      ),
      (d) => ({
        department_id: d.id,
        name: d.name,
        description: d.description ?? '',
        created_at: iso(d.createdAt),
      }),
    ),

  'teams.csv': (c) =>
    mapBatches(
      batches((after, take) =>
        prisma.team.findMany({
          where: { organizationId: c.organizationId, ...cursor(after) },
          orderBy: { id: 'asc' },
          take,
          select: {
            id: true,
            name: true,
            description: true,
            createdAt: true,
            department: { select: { name: true } },
          },
        }),
      ),
      (t) => ({
        team_id: t.id,
        name: t.name,
        department: t.department?.name ?? '',
        description: t.description ?? '',
        created_at: iso(t.createdAt),
      }),
    ),

  'team-members.csv': (c) =>
    mapBatches(
      batches((after, take) =>
        prisma.teamMember.findMany({
          where: { organizationId: c.organizationId, ...cursor(after) },
          orderBy: { id: 'asc' },
          take,
          select: { id: true, teamId: true, memberId: true, role: true, addedAt: true },
        }),
      ),
      (t) => ({
        team_id: t.teamId,
        member_id: t.memberId,
        role: t.role,
        added_at: iso(t.addedAt),
      }),
    ),

  'projects.csv': (c) =>
    mapBatches(
      batches((after, take) =>
        prisma.project.findMany({
          where: { organizationId: c.organizationId, ...cursor(after) },
          orderBy: { id: 'asc' },
          take,
          select: {
            id: true,
            key: true,
            name: true,
            description: true,
            status: true,
            priority: true,
            visibility: true,
            ownerId: true,
            managerId: true,
            startDate: true,
            targetDate: true,
            reviewRequired: true,
            testingRequired: true,
            allowSelfApproval: true,
            archivedAt: true,
            createdAt: true,
          },
        }),
      ),
      (p) => ({
        project_id: p.id,
        key: p.key,
        name: p.name,
        description: p.description ?? '',
        status: p.status,
        priority: p.priority,
        visibility: p.visibility,
        owner_member_id: p.ownerId ?? '',
        manager_member_id: p.managerId ?? '',
        start_date: day(p.startDate),
        target_date: day(p.targetDate),
        review_required: p.reviewRequired,
        testing_required: p.testingRequired,
        allow_self_approval: p.allowSelfApproval,
        archived_at: iso(p.archivedAt),
        created_at: iso(p.createdAt),
      }),
    ),

  'project-members.csv': (c) =>
    mapBatches(
      batches((after, take) =>
        prisma.projectMember.findMany({
          where: { organizationId: c.organizationId, ...cursor(after) },
          orderBy: { id: 'asc' },
          take,
          select: { id: true, projectId: true, memberId: true, addedAt: true },
        }),
      ),
      (m) => ({ project_id: m.projectId, member_id: m.memberId, added_at: iso(m.addedAt) }),
    ),

  'project-teams.csv': (c) =>
    mapBatches(
      batches((after, take) =>
        prisma.projectTeam.findMany({
          where: { organizationId: c.organizationId, ...cursor(after) },
          orderBy: { id: 'asc' },
          take,
          select: { id: true, projectId: true, teamId: true, addedAt: true },
        }),
      ),
      (t) => ({ project_id: t.projectId, team_id: t.teamId, added_at: iso(t.addedAt) }),
    ),

  'milestones.csv': (c) =>
    mapBatches(
      batches((after, take) =>
        prisma.milestone.findMany({
          where: { organizationId: c.organizationId, ...cursor(after) },
          orderBy: { id: 'asc' },
          take,
          select: {
            id: true,
            name: true,
            description: true,
            dueDate: true,
            completedAt: true,
            createdAt: true,
            project: { select: { key: true } },
          },
        }),
      ),
      (m) => ({
        milestone_id: m.id,
        project_key: m.project.key,
        name: m.name,
        description: m.description ?? '',
        due_date: day(m.dueDate),
        completed_at: iso(m.completedAt),
        created_at: iso(m.createdAt),
      }),
    ),

  'issues.csv': (c) =>
    mapBatches(
      batches((after, take) =>
        prisma.issue.findMany({
          where: { organizationId: c.organizationId, ...cursor(after) },
          orderBy: { id: 'asc' },
          take,
          select: {
            id: true,
            number: true,
            title: true,
            description: true,
            priority: true,
            assigneeId: true,
            reviewerId: true,
            reporterId: true,
            startDate: true,
            dueDate: true,
            estimateHours: true,
            createdAt: true,
            updatedAt: true,
            deletedAt: true,
            project: { select: { key: true } },
            type: { select: { name: true } },
            status: { select: { name: true, category: true } },
            parent: { select: { number: true, project: { select: { key: true } } } },
            mergedInto: { select: { number: true, project: { select: { key: true } } } },
          },
        }),
      ),
      (i) => ({
        issue_key: key(i.project, i.number),
        project_key: i.project.key,
        type: i.type.name,
        status: i.status.name,
        status_category: i.status.category,
        title: i.title,
        description: i.description ?? '',
        priority: i.priority,
        assignee_member_id: i.assigneeId ?? '',
        reviewer_member_id: i.reviewerId ?? '',
        reporter_member_id: i.reporterId ?? '',
        parent_issue_key: keyOf(i.parent),
        start_date: day(i.startDate),
        due_date: day(i.dueDate),
        estimate_hours: i.estimateHours?.toString() ?? '',
        created_at: iso(i.createdAt),
        updated_at: iso(i.updatedAt),
        deleted_at: iso(i.deletedAt),
        merged_into_key: keyOf(i.mergedInto),
      }),
    ),

  'custom-fields.csv': (c) =>
    mapBatches(
      batches((after, take) =>
        prisma.customFieldDefinition.findMany({
          where: { organizationId: c.organizationId, ...cursor(after) },
          orderBy: { id: 'asc' },
          take,
          select: {
            id: true,
            name: true,
            type: true,
            scope: true,
            required: true,
            deletedAt: true,
            options: { orderBy: { position: 'asc' }, select: { label: true } },
          },
        }),
      ),
      (f) => ({
        field_id: f.id,
        name: f.name,
        type: f.type,
        scope: f.scope,
        required: f.required,
        options: f.options.map((o) => o.label).join(' | '),
        deleted_at: iso(f.deletedAt),
      }),
    ),

  'issue-custom-field-values.csv': (c) =>
    mapBatches(
      batches((after, take) =>
        prisma.customFieldValue.findMany({
          where: { organizationId: c.organizationId, ...cursor(after) },
          orderBy: { id: 'asc' },
          take,
          select: {
            id: true,
            textValue: true,
            numberValue: true,
            dateValue: true,
            boolValue: true,
            memberValueId: true,
            issue: { select: { number: true, project: { select: { key: true } } } },
            field: { select: { name: true, type: true } },
            options: { select: { option: { select: { label: true } } } },
          },
        }),
      ),
      (v) => {
        const chosen = v.options.map((o) => o.option.label);
        const value =
          chosen.length > 0
            ? chosen.join(' | ')
            : (v.textValue ??
              v.numberValue?.toString() ??
              (v.dateValue ? day(v.dateValue) : null) ??
              (v.boolValue === null ? null : String(v.boolValue)) ??
              v.memberValueId ??
              '');
        return {
          issue_key: keyOf(v.issue),
          field_name: v.field.name,
          field_type: v.field.type,
          value,
        };
      },
    ),

  'labels.csv': (c) =>
    mapBatches(
      batches((after, take) =>
        prisma.label.findMany({
          where: { organizationId: c.organizationId, ...cursor(after) },
          orderBy: { id: 'asc' },
          take,
          select: { id: true, name: true, color: true, createdAt: true },
        }),
      ),
      (l) => ({ label_id: l.id, name: l.name, color: l.color, created_at: iso(l.createdAt) }),
    ),

  // One page of issues at a time; each issue's labels become rows.
  'issue-labels.csv': (c) =>
    flatBatches(
      batches((after, take) =>
        prisma.issue.findMany({
          where: { organizationId: c.organizationId, labels: { some: {} }, ...cursor(after) },
          orderBy: { id: 'asc' },
          take,
          select: {
            id: true,
            number: true,
            project: { select: { key: true } },
            labels: { select: { label: { select: { name: true } } } },
          },
        }),
      ),
      (i) =>
        i.labels.map((l) => ({ issue_key: key(i.project, i.number), label_name: l.label.name })),
    ),

  'comments.csv': (c) =>
    mapBatches(
      batches((after, take) =>
        prisma.comment.findMany({
          where: { organizationId: c.organizationId, deletedAt: null, ...cursor(after) },
          orderBy: { id: 'asc' },
          take,
          select: {
            id: true,
            parentId: true,
            authorId: true,
            bodyText: true,
            createdAt: true,
            editedAt: true,
            issue: { select: { number: true, project: { select: { key: true } } } },
          },
        }),
      ),
      (m) => ({
        comment_id: m.id,
        issue_key: keyOf(m.issue),
        parent_comment_id: m.parentId ?? '',
        author_member_id: m.authorId ?? '',
        body_text: m.bodyText,
        created_at: iso(m.createdAt),
        edited_at: iso(m.editedAt),
      }),
    ),

  'time-off.csv': (c) =>
    mapBatches(
      batches((after, take) =>
        prisma.timeOffEntry.findMany({
          where: { organizationId: c.organizationId, ...cursor(after) },
          orderBy: { id: 'asc' },
          take,
          select: {
            id: true,
            memberId: true,
            startDate: true,
            endDate: true,
            halfDay: true,
            type: true,
            status: true,
            reason: true,
            approverId: true,
            decidedAt: true,
            decisionNote: true,
            createdAt: true,
          },
        }),
      ),
      (t) => ({
        entry_id: t.id,
        member_id: t.memberId,
        start_date: day(t.startDate),
        end_date: day(t.endDate),
        half_day: t.halfDay,
        type: t.type,
        status: t.status,
        reason: t.reason ?? '',
        approver_member_id: t.approverId ?? '',
        decided_at: iso(t.decidedAt),
        decision_note: t.decisionNote ?? '',
        created_at: iso(t.createdAt),
      }),
    ),

  'holiday-calendars.csv': (c) =>
    mapBatches(
      batches((after, take) =>
        prisma.holidayCalendar.findMany({
          where: { organizationId: c.organizationId, ...cursor(after) },
          orderBy: { id: 'asc' },
          take,
          select: { id: true, name: true, teamId: true },
        }),
      ),
      (h) => ({ calendar_id: h.id, name: h.name, team_id: h.teamId ?? '' }),
    ),

  'holidays.csv': (c) =>
    mapBatches(
      batches((after, take) =>
        prisma.holiday.findMany({
          where: { organizationId: c.organizationId, ...cursor(after) },
          orderBy: { id: 'asc' },
          take,
          select: { id: true, calendarId: true, date: true, name: true, halfDay: true },
        }),
      ),
      (h) => ({
        calendar_id: h.calendarId,
        date: day(h.date),
        name: h.name,
        half_day: h.halfDay,
      }),
    ),

  'work-logs.csv': (c) =>
    mapBatches(
      batches((after, take) =>
        prisma.workLog.findMany({
          where: { organizationId: c.organizationId, deletedAt: null, ...cursor(after) },
          orderBy: { id: 'asc' },
          take,
          select: {
            id: true,
            memberId: true,
            workDate: true,
            minutes: true,
            note: true,
            source: true,
            needsReview: true,
            createdAt: true,
            issue: { select: { number: true, project: { select: { key: true } } } },
          },
        }),
      ),
      (w) => ({
        work_log_id: w.id,
        issue_key: keyOf(w.issue),
        member_id: w.memberId ?? '',
        work_date: day(w.workDate),
        minutes: w.minutes,
        note: w.note ?? '',
        source: w.source,
        needs_review: w.needsReview,
        created_at: iso(w.createdAt),
      }),
    ),

  'reviews.csv': (c) =>
    mapBatches(
      batches((after, take) =>
        prisma.review.findMany({
          where: { organizationId: c.organizationId, ...cursor(after) },
          orderBy: { id: 'asc' },
          take,
          select: {
            id: true,
            decision: true,
            decidedById: true,
            reviewerId: true,
            requestedById: true,
            selfApproved: true,
            comment: true,
            createdAt: true,
            issue: { select: { number: true, project: { select: { key: true } } } },
          },
        }),
      ),
      (r) => ({
        review_id: r.id,
        issue_key: keyOf(r.issue),
        decision: r.decision,
        decided_by_member_id: (r.decidedById && c.memberOfUser.get(r.decidedById)) || '',
        reviewer_member_id: r.reviewerId ?? '',
        requested_by_member_id: (r.requestedById && c.memberOfUser.get(r.requestedById)) || '',
        self_approved: r.selfApproved,
        comment: r.comment ?? '',
        created_at: iso(r.createdAt),
      }),
    ),

  'blockers.csv': (c) =>
    mapBatches(
      batches((after, take) =>
        prisma.blocker.findMany({
          where: { organizationId: c.organizationId, ...cursor(after) },
          orderBy: { id: 'asc' },
          take,
          select: {
            id: true,
            reason: true,
            raisedById: true,
            raisedAt: true,
            resolvedById: true,
            resolvedAt: true,
            resolutionNote: true,
            issue: { select: { number: true, project: { select: { key: true } } } },
            blockingIssue: { select: { number: true, project: { select: { key: true } } } },
          },
        }),
      ),
      (b) => ({
        blocker_id: b.id,
        issue_key: keyOf(b.issue),
        blocking_issue_key: keyOf(b.blockingIssue),
        reason: b.reason,
        raised_by_member_id: b.raisedById ?? '',
        raised_at: iso(b.raisedAt),
        resolved_by_member_id: b.resolvedById ?? '',
        resolved_at: iso(b.resolvedAt),
        resolution_note: b.resolutionNote ?? '',
      }),
    ),
};

async function* mapBatches<T>(source: AsyncIterable<T[]>, map: (row: T) => Record<string, unknown>): Source {
  for await (const rows of source) yield rows.map(map);
}

async function* flatBatches<T>(
  source: AsyncIterable<T[]>,
  map: (row: T) => Record<string, unknown>[],
): Source {
  for await (const rows of source) yield rows.flatMap(map);
}

/** A CSV as a byte stream: a BOM (so Excel reads accents), the header, then one chunk per batch. */
function csvStream(columns: string[], source: Source, counted: (rows: number) => void): Readable {
  async function* chunks() {
    yield `\uFEFF${csvRow(columns)}`;
    for await (const rows of source) {
      counted(rows.length);
      yield rows.map((row) => csvRow(columns.map((c) => row[c]))).join('');
    }
  }
  return Readable.from(chunks(), { objectMode: false });
}

/**
 * Adds one entry and waits until archiver has taken all of it. Entries are added one at a time on
 * purpose: archiver starts reading a stream the moment it is appended, so appending them all at
 * once would run every file's first query together and buffer them all. A stream that fails does
 * not tell archiver (it is only piped), so its error is caught here.
 */
function appendEntry(archive: archiver.Archiver, source: Readable | string, name: string): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const cleanup = () => {
      archive.off('entry', onEntry);
      archive.off('error', onError);
      if (typeof source !== 'string') source.off('error', onError);
    };
    const onEntry = (entry: { name: string }) => {
      if (entry.name !== name) return;
      cleanup();
      resolve();
    };
    const onError = (err: Error) => {
      cleanup();
      reject(err);
    };
    archive.on('entry', onEntry);
    archive.on('error', onError);
    if (typeof source !== 'string') source.on('error', onError);
    archive.append(source, { name });
  });
}

/** Writes the whole ZIP to `file`: README, workspace, every CSV, and the manifest (it needs the counts) last. */
async function writeZip(
  file: string,
  ctx: Ctx,
  info: { workspaceName: string; exportedAt: string; workspaceJson: string },
): Promise<void> {
  const archive = archiver('zip', { zlib: { level: 6 } });
  const written = pipeline(archive, createWriteStream(file));
  written.catch(() => undefined); // reported through the awaits below; never left unhandled
  const counts: Record<string, number> = {};
  try {
    await appendEntry(archive, buildExportReadme(info), 'README.txt');
    await appendEntry(archive, info.workspaceJson, 'workspace.json');
    for (const file of EXPORT_CSV_FILES) {
      const source = SOURCES[file.name];
      if (!source) throw new Error(`No source for ${file.name}`);
      const stream = csvStream(
        file.columns.map((c) => c.name),
        source(ctx),
        (n) => (counts[file.name] = (counts[file.name] ?? 0) + n),
      );
      await appendEntry(archive, stream, file.name);
    }
    const manifest = {
      format_version: 1,
      exported_at: info.exportedAt,
      organization_id: ctx.organizationId,
      files: EXPORT_CSV_FILES.map((f) => ({ name: f.name, rows: counts[f.name] ?? 0 })),
    };
    await appendEntry(archive, JSON.stringify(manifest, null, 2), 'manifest.json');
    await archive.finalize();
    await written;
  } catch (err) {
    archive.abort();
    throw err;
  }
}

const storageKeyFor = (organizationId: string, exportId: string) =>
  `orgs/${organizationId}/exports/${exportId}.zip`;

type Failure = { message: string; stuck?: boolean };

/**
 * Marks an export failed, frees the one-at-a-time slot, writes the audit entry and the
 * `data_export.failed` outbox event in the SAME transaction, then relays the event. Only a queued
 * or running export can fail: one that already finished, or was failed by the purge job, is left
 * alone. Returns whether this call did it.
 */
export async function failDataExport(exportId: string, failure: Failure, now = new Date()) {
  const result = await prisma.$transaction(async (tx) => {
    const row = await tx.dataExport.findUnique({
      where: { id: exportId },
      select: { id: true, organizationId: true, requestedById: true, requestedBy: { select: { userId: true } } },
    });
    if (!row) return null;
    const changed = await tx.dataExport.updateMany({
      where: { id: exportId, status: { in: ['queued', 'running'] } },
      data: {
        status: 'failed',
        activeOrganizationId: null,
        finishedAt: now,
        error: failure.message.slice(0, 500),
      },
    });
    if (changed.count === 0) return null;
    await audit.record(tx, {
      organizationId: row.organizationId,
      actorId: null,
      action: 'data_export.failed',
      resourceType: 'organization',
      resourceId: row.organizationId,
      metadata: { exportId, reason: failure.message.slice(0, 200), stuck: failure.stuck === true },
    });
    const payload: DataExportFailedEvent = {
      organizationId: row.organizationId,
      exportId,
      actorId: null,
      requestedById: row.requestedById,
    };
    const event = await tx.outboxEvent.create({
      data: { organizationId: row.organizationId, type: OUTBOX_DATA_EXPORT_FAILED, payload },
      select: { id: true },
    });
    return { eventId: event.id, organizationId: row.organizationId };
  });
  if (!result) return false;
  // The partial file, if one was uploaded before the failure. Best effort.
  await getStorage()
    .remove(storageKeyFor(result.organizationId, exportId))
    .catch(() => undefined);
  await relayOutboxEvent(result.eventId);
  return true;
}

/**
 * Builds one export. Safe to call twice: only a `queued` row is claimed, and the finish is a
 * compare-and-set on `running`, so a run that the purge job already failed changes nothing and
 * removes its own file.
 */
export async function runDataExport(exportId: string, now = new Date()): Promise<'done' | 'skipped' | 'failed'> {
  const claimed = await prisma.dataExport.updateMany({
    where: { id: exportId, status: 'queued' },
    data: { status: 'running', startedAt: now },
  });
  if (claimed.count === 0) return 'skipped';

  let dir: string | null = null;
  try {
    const row = await prisma.dataExport.findUniqueOrThrow({
      where: { id: exportId },
      select: {
        id: true,
        organizationId: true,
        requestedBy: { select: { id: true, userId: true, user: { select: { name: true } } } },
        organization: {
          select: {
            id: true,
            name: true,
            slug: true,
            timezone: true,
            auditRetentionDays: true,
            createdAt: true,
          },
        },
      },
    });
    const org = row.organization;
    const members = await prisma.organizationMember.findMany({
      where: { organizationId: org.id },
      select: { id: true, userId: true },
    });
    const ctx: Ctx = {
      organizationId: org.id,
      memberOfUser: new Map(members.map((m) => [m.userId, m.id])),
    };
    const exportedAt = now.toISOString();

    dir = await mkdtemp(path.join(tmpdir(), 'workhuddle-export-'));
    const file = path.join(dir, 'export.zip');
    await writeZip(file, ctx, {
      workspaceName: org.name,
      exportedAt,
      workspaceJson: JSON.stringify(
        {
          id: org.id,
          name: org.name,
          slug: org.slug,
          timezone: org.timezone,
          audit_retention_days: org.auditRetentionDays,
          created_at: org.createdAt.toISOString(),
          exported_by: row.requestedBy
            ? { member_id: row.requestedBy.id, name: row.requestedBy.user.name }
            : null,
          includes_private_projects: true,
          includes_attachments: false,
        },
        null,
        2,
      ),
    });

    const size = (await stat(file)).size;
    const storageKey = storageKeyFor(org.id, exportId);
    await getStorage().putStream(storageKey, createReadStream(file), 'application/zip', size);

    const privateProjects = await prisma.project.count({
      where: { organizationId: org.id, visibility: 'private' },
    });
    const finishedAt = new Date();
    const finished = await prisma.$transaction(async (tx) => {
      const result = await tx.dataExport.updateMany({
        where: { id: exportId, status: 'running' },
        data: {
          status: 'done',
          storageKey,
          sizeBytes: BigInt(size),
          finishedAt,
          expiresAt: exportExpiry(finishedAt),
          activeOrganizationId: null,
          error: null,
        },
      });
      if (result.count === 0) return false;
      await audit.record(tx, {
        organizationId: org.id,
        actorId: row.requestedBy?.userId ?? null,
        action: 'data_export.completed',
        resourceType: 'organization',
        resourceId: org.id,
        metadata: {
          exportId,
          sizeBytes: size,
          includesPrivateProjects: true,
          privateProjects,
          includesAttachments: false,
        },
      });
      return true;
    });
    if (!finished) {
      // The purge job failed this export while it was still being built. Nobody can reach the
      // file, so it goes.
      await getStorage().remove(storageKey).catch(() => undefined);
      return 'skipped';
    }
    return 'done';
  } catch (err) {
    logger.error({ err, exportId }, 'Data export failed');
    const message =
      err instanceof ExportError
        ? err.message
        : `The export could not be built (${err instanceof Error ? err.name : 'error'}). Try again later.`;
    await failDataExport(exportId, { message }).catch((e) =>
      logger.error({ err: e, exportId }, 'Could not record the failed data export'),
    );
    return 'failed';
  } finally {
    if (dir) await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}

/**
 * The cleanup half. For every workspace at once:
 *  1. a queued or running export older than an hour is marked failed (this frees the slot);
 *  2. a queued export older than two minutes is handed to the queue again (Redis may have been down);
 *  3. a finished export past its expiry has its file deleted and is marked expired.
 * A file that cannot be deleted stays `done` and is tried again on the next run.
 */
export async function purgeDataExports(now = new Date()) {
  const stuckBefore = new Date(now.getTime() - DATA_EXPORT_STUCK_MINUTES * 60_000);
  const stuck = await prisma.dataExport.findMany({
    where: {
      OR: [
        { status: 'queued', createdAt: { lt: stuckBefore } },
        { status: 'running', startedAt: { lt: stuckBefore } },
      ],
    },
    select: { id: true },
    take: 100,
  });
  let failed = 0;
  for (const row of stuck) {
    if (await failDataExport(row.id, { message: 'The export did not finish within an hour.', stuck: true }, now)) {
      failed += 1;
    }
  }

  const waiting = await prisma.dataExport.findMany({
    where: { status: 'queued', createdAt: { lt: new Date(now.getTime() - REQUEUE_AFTER_MS) } },
    select: { id: true },
    take: 100,
  });
  for (const row of waiting) {
    await enqueueDataExport(row.id).catch((err) =>
      logger.warn({ err, exportId: row.id }, 'Could not re-queue a data export'),
    );
  }

  const due = await prisma.dataExport.findMany({
    where: { status: 'done', expiresAt: { lte: now } },
    select: { id: true, organizationId: true, storageKey: true },
    orderBy: { expiresAt: 'asc' },
    take: 100,
  });
  let expired = 0;
  for (const row of due) {
    try {
      if (row.storageKey) await getStorage().remove(row.storageKey);
    } catch (err) {
      logger.warn({ err, exportId: row.id }, 'Could not delete an expired data export; will retry');
      continue;
    }
    const marked = await prisma.$transaction(async (tx) => {
      const result = await tx.dataExport.updateMany({
        where: { id: row.id, status: 'done' },
        data: { status: 'expired', storageKey: null },
      });
      if (result.count === 0) return false;
      await audit.record(tx, {
        organizationId: row.organizationId,
        actorId: null,
        action: 'data_export.expired',
        resourceType: 'organization',
        resourceId: row.organizationId,
        metadata: { exportId: row.id },
      });
      return true;
    });
    if (marked) expired += 1;
  }
  return { failed, requeued: waiting.length, expired };
}

/** Starts the queue's worker (one build at a time) and the purge schedule. */
export async function startDataExportJobs() {
  const queue = new Queue(DATA_EXPORT_QUEUE, { connection: createRedis() });
  await queue.upsertJobScheduler('purge-data-exports', { every: PURGE_EVERY_MS });
  const worker = new Worker<{ exportId?: string }>(
    DATA_EXPORT_QUEUE,
    async (job) => {
      if (job.name === 'build' && job.data.exportId) {
        logger.info({ exportId: job.data.exportId, outcome: await runDataExport(job.data.exportId) }, 'Data export job');
      }
      if (job.name === 'purge-data-exports') {
        const result = await purgeDataExports();
        if (result.failed + result.requeued + result.expired > 0) logger.info(result, 'Data export cleanup');
      }
    },
    // One build at a time per worker process: it is slow disk and database work.
    { connection: createRedis(), concurrency: 1 },
  );
  worker.on('failed', (job, err) =>
    logger.warn({ jobId: job?.id, err: err.message }, 'Data export queue job failed'),
  );
  const close = () => Promise.all([worker.close(), queue.close()]);
  process.once('SIGINT', () => void close());
  process.once('SIGTERM', () => void close());
  return { close };
}
