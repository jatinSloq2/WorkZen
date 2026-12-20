import { randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import {
  IMPORT_EXPIRY_HOURS,
  IMPORT_FILE_EXTENSIONS,
  IMPORT_MAX_BYTES,
  IMPORT_MAX_STORED_PROBLEM_ROWS,
  IMPORT_PROBLEMS_PAGE_SIZE,
  applyImportPreset,
  can,
  defaultImportOptions,
  importMappingSchema,
  importOptionsSchema,
  scopeFor,
  validateImport,
  type ApplyImportPresetInput,
  type CsvDelimiterName,
  type ImportJobDto,
  type ImportMapping,
  type ImportOptions,
  type ImportPreviewSummaryDto,
  type ImportProblemsPageDto,
  type ImportProblemsQuery,
  type ImportRowProblemsDto,
  type SaveImportMappingInput,
  type ImportFileProblemDto,
} from '@work/shared';
import { readCsv } from '../../lib/csv-file';
import { AppError, fieldError } from '../../lib/errors';
import { prisma } from '../../lib/prisma';
import { getStorage } from '../../lib/storage';
import type { OrgContext } from '../../middleware/organization';
import * as audit from '../audit/audit.service';
import * as customFieldsRepo from '../custom-fields/custom-fields.repository';
import * as projectsRepo from '../projects/projects.repository';
import { gatherRefs } from './csv-import.references';
import * as repo from './csv-import.repository';
import { buildRunDto } from './csv-import.run-dto';
import { RUN_STATUSES } from './csv-import.run.repository';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Drafts one person may have open at once, so uploads cannot fill the storage. */
export const MAX_OPEN_DRAFTS = 10;

const notFound = () => new AppError(404, 'IMPORT_NOT_FOUND', 'Import not found');
const expired = () =>
  new AppError(410, 'IMPORT_EXPIRED', 'This import expired. Upload the file again to start a new one');

/** Some MariaDB setups hand JSON back as text, so accept both. */
function readJson<T>(value: unknown): T | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') {
    try {
      return JSON.parse(value) as T;
    } catch {
      return null;
    }
  }
  return value as T;
}

// ---------- Access ----------

/**
 * The project, if the caller may import into it. A project the caller cannot open is 404 (private
 * projects do not reveal themselves). One they can open but may not import into is 403: owners and
 * admins everywhere, a manager only in projects they own or manage (the `own` scope).
 */
export async function loadProject(ctx: OrgContext, projectId: string) {
  if (!UUID.test(projectId)) throw new AppError(404, 'PROJECT_NOT_FOUND', 'Project not found');
  const project = await projectsRepo.findVisible(
    ctx.organization.id,
    projectId,
    projectsRepo.visibleProjects(ctx.membership.role, ctx.membership.id),
  );
  if (!project) throw new AppError(404, 'PROJECT_NOT_FOUND', 'Project not found');
  const scope = scopeFor(ctx.membership.role, 'import.manage');
  const runs = project.ownerId === ctx.membership.id || project.managerId === ctx.membership.id;
  if (!(scope === 'all' || (scope === 'own' && runs))) {
    throw new AppError(403, 'FORBIDDEN', 'You do not have permission to do this');
  }
  return project;
}

const assertNotArchived = (project: { archivedAt: Date | null }) => {
  if (project.archivedAt) {
    throw new AppError(409, 'PROJECT_ARCHIVED', 'This project is archived. Restore it to import issues');
  }
};

export async function loadJob(
  ctx: OrgContext,
  projectId: string,
  jobId: string,
  opts: { allowExpired?: boolean; allowRun?: boolean } = {},
) {
  const project = await loadProject(ctx, projectId);
  if (!UUID.test(jobId)) throw notFound();
  const job = await repo.findJob(ctx.organization.id, project.id, jobId);
  if (!job) throw notFound();
  // Phase 12B-2b: a confirmed job is past the draft stage. Its time limit is the result's
  // retention (see the purge job), not the 24 hours of a draft, and drafts' endpoints refuse it.
  if (RUN_STATUSES.includes(job.status)) {
    if (!opts.allowRun) {
      throw new AppError(409, 'IMPORT_ALREADY_CONFIRMED', 'This import was already confirmed and can no longer be changed');
    }
    return { project, job };
  }
  if (!opts.allowExpired && (job.status === 'expired' || job.expiresAt <= new Date())) throw expired();
  return { project, job };
}

// ---------- DTO ----------

function optionsOf(job: repo.JobRow): ImportOptions {
  const parsed = importOptionsSchema.safeParse(readJson(job.options) ?? {});
  return parsed.success ? parsed.data : defaultImportOptions();
}

function mappingOf(job: repo.JobRow): ImportMapping | null {
  const raw = readJson(job.mapping);
  if (!raw) return null;
  const parsed = importMappingSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

export async function toDto(ctx: OrgContext, projectId: string, job: repo.JobRow): Promise<ImportJobDto> {
  const defs = await customFieldsRepo.applicableTo(ctx.organization.id, projectId);
  return {
    id: job.id,
    projectId: job.projectId,
    status: job.status,
    fileName: job.originalFileName,
    fileSize: job.fileSize,
    delimiter: job.delimiter as CsvDelimiterName,
    rowCount: job.rowCount,
    headers: readJson<string[]>(job.columnHeaders) ?? [],
    sampleRows: readJson<string[][]>(job.sampleRows) ?? [],
    fileProblems: readJson<ImportFileProblemDto[]>(job.fileProblems) ?? [],
    mapping: mappingOf(job),
    options: optionsOf(job),
    preview: readJson<ImportPreviewSummaryDto>(job.previewSummary),
    customFields: defs.map((d) => ({ id: d.id, name: d.name, type: d.type, required: d.required })),
    canCreateLabels: can(ctx.membership.role, 'labels.manage'),
    createdAt: job.createdAt.toISOString(),
    expiresAt: job.expiresAt.toISOString(),
    run: await buildRunDto(job),
  };
}

// ---------- Upload ----------

export function extensionOf(filename: string) {
  const dot = filename.lastIndexOf('.');
  return dot < 0 ? '' : filename.slice(dot + 1).toLowerCase();
}

export async function upload(
  ctx: OrgContext,
  projectId: string,
  input: { filename: string; delimiter?: CsvDelimiterName; body: unknown },
) {
  const { organization, membership, user } = ctx;
  const project = await loadProject(ctx, projectId);
  assertNotArchived(project);

  if (!(IMPORT_FILE_EXTENSIONS as readonly string[]).includes(extensionOf(input.filename))) {
    throw new AppError(415, 'UNSUPPORTED_FILE_TYPE', 'Upload a .csv file (a .tsv or .txt file with tabs also works)');
  }
  const body = input.body;
  if (!Buffer.isBuffer(body) || body.length === 0) throw new AppError(422, 'EMPTY_FILE', 'The file is empty');
  if (body.length > IMPORT_MAX_BYTES) {
    throw new AppError(413, 'FILE_TOO_LARGE', `Files can be up to ${IMPORT_MAX_BYTES / (1024 * 1024)} MB`);
  }
  if ((await repo.countOpenDrafts(organization.id, membership.id)) >= MAX_OPEN_DRAFTS) {
    throw new AppError(
      409,
      'TOO_MANY_IMPORTS',
      `You have ${MAX_OPEN_DRAFTS} imports waiting. Finish or delete one before you upload another`,
    );
  }

  // Judge the file BEFORE anything is stored: a refused file leaves nothing behind.
  const read = readCsv(body, { delimiter: input.delimiter, collectRows: false });

  const id = randomUUID();
  // The key holds ids only, never the file name.
  const storageKey = `orgs/${organization.id}/imports/${id}`;
  const storage = getStorage();
  await storage.put(storageKey, body, 'text/csv');
  try {
    const job = await prisma.$transaction(async (tx) => {
      const created = await repo.createJob(
        {
          id,
          organizationId: organization.id,
          projectId: project.id,
          createdById: membership.id,
          status: 'uploaded',
          originalFileName: input.filename.slice(0, 255),
          storageKey,
          fileSize: body.length,
          delimiter: read.delimiter,
          rowCount: read.rowCount,
          columnHeaders: read.headers,
          sampleRows: read.sampleRows,
          fileProblems: read.problems as unknown as Prisma.InputJsonValue,
          expiresAt: new Date(Date.now() + IMPORT_EXPIRY_HOURS * 60 * 60 * 1000),
        },
        tx,
      );
      await audit.record(tx, {
        organizationId: organization.id,
        actorId: user.id,
        action: 'import.uploaded',
        resourceType: 'import_job',
        resourceId: created.id,
        metadata: {
          projectId: project.id,
          rows: read.rowCount,
          columns: read.headers.length,
          bytes: body.length,
          delimiter: read.delimiter,
        },
      });
      return created;
    });
    return toDto(ctx, project.id, job);
  } catch (err) {
    await storage.remove(storageKey).catch(() => undefined);
    throw err;
  }
}

// ---------- Read, map, preset ----------

export async function get(ctx: OrgContext, projectId: string, jobId: string) {
  const { project, job } = await loadJob(ctx, projectId, jobId, { allowRun: true });
  return toDto(ctx, project.id, job);
}

/** Every mapped column must exist in the file. The shape was checked by the schema. */
function assertColumnsExist(mapping: ImportMapping, width: number) {
  const bad = (field: string, col: number) =>
    fieldError(422, 'VALIDATION_FAILED', `mapping.${field}`, `Column ${col + 1} is not in the file, which has ${width} columns`);
  for (const [field, value] of Object.entries(mapping)) {
    if (typeof value === 'number' && value >= width) throw bad(field, value);
    if (field === 'labels') {
      for (const c of mapping.labels ?? []) if (c >= width) throw bad(field, c);
    }
    if (field === 'customFields') {
      for (const f of mapping.customFields ?? []) if (f.column >= width) throw bad(`customFields.${f.name}`, f.column);
    }
  }
}

async function persistMapping(
  ctx: OrgContext,
  project: { id: string },
  job: repo.JobRow,
  mapping: ImportMapping,
  options: ImportOptions,
) {
  const width = (readJson<string[]>(job.columnHeaders) ?? []).length;
  assertColumnsExist(mapping, width);
  const applied = await repo.saveMapping(
    ctx.organization.id,
    job.id,
    mapping as unknown as Prisma.InputJsonValue,
    options as unknown as Prisma.InputJsonValue,
  );
  if (applied !== 1) throw expired();
  const fresh = await repo.findJob(ctx.organization.id, project.id, job.id);
  if (!fresh) throw notFound();
  return toDto(ctx, project.id, fresh);
}

export async function saveMapping(
  ctx: OrgContext,
  projectId: string,
  jobId: string,
  input: SaveImportMappingInput,
) {
  const { project, job } = await loadJob(ctx, projectId, jobId);
  assertNotArchived(project);
  return persistMapping(ctx, project, job, input.mapping, input.options);
}

export async function applyPreset(
  ctx: OrgContext,
  projectId: string,
  jobId: string,
  input: ApplyImportPresetInput,
) {
  const { project, job } = await loadJob(ctx, projectId, jobId);
  assertNotArchived(project);
  const headers = readJson<string[]>(job.columnHeaders) ?? [];
  const result = applyImportPreset(headers, input.preset, { dateFormat: input.dateFormat });
  const parsed = importMappingSchema.safeParse(result.mapping);
  if (result.mapping.title === undefined || !parsed.success) {
    throw new AppError(
      422,
      'PRESET_NOT_MATCHED',
      'This file does not look like a Jira export: it has no “Summary” column. Map the columns by hand instead',
    );
  }
  const dto = await persistMapping(ctx, project, job, parsed.data, result.options);
  return { job: dto, matched: result.matched, unmatched: result.unmatched };
}

// ---------- Preview (dry run) ----------

export async function preview(ctx: OrgContext, projectId: string, jobId: string) {
  const { organization, user } = ctx;
  const { project, job } = await loadJob(ctx, projectId, jobId);
  assertNotArchived(project);
  const mapping = mappingOf(job);
  if (!mapping) {
    throw new AppError(422, 'MAPPING_REQUIRED', 'Map the columns first. The title is required');
  }
  const options = optionsOf(job);
  if (!job.storageKey) throw expired();
  const revision = job.revision;

  // The stored file is read back and parsed again, bounded by the same limits as the upload.
  const bytes = await getStorage().get(job.storageKey, IMPORT_MAX_BYTES);
  const read = readCsv(bytes, { delimiter: job.delimiter as CsvDelimiterName, collectRows: true });
  const refs = await gatherRefs(ctx, project, read.rows, mapping, options);
  const result = validateImport({ headers: read.headers, rows: read.rows, mapping, options, refs });

  const isError = (r: ImportRowProblemsDto) => r.problems.some((p) => p.severity === 'error');
  const errors = result.problemRows.filter(isError);
  const warnings = result.problemRows.filter((r) => !isError(r));
  const keptErrors = errors.slice(0, IMPORT_MAX_STORED_PROBLEM_ROWS);
  const keptWarnings = warnings.slice(0, IMPORT_MAX_STORED_PROBLEM_ROWS - keptErrors.length);
  const kept = [...keptErrors, ...keptWarnings].sort((a, b) => a.row - b.row);

  const summary: ImportPreviewSummaryDto = {
    revision,
    checkedAt: new Date().toISOString(),
    ...result.summary,
    problemsTruncated: kept.length < result.problemRows.length,
    keptProblemRows: kept.length,
  };

  await prisma.$transaction(async (tx) => {
    const saved = await repo.savePreview(
      organization.id,
      job.id,
      revision,
      summary as unknown as Prisma.InputJsonValue,
      kept as unknown as Prisma.InputJsonValue,
      tx,
    );
    if (saved !== 1) {
      throw new AppError(
        409,
        'IMPORT_CHANGED',
        'The mapping changed while the file was being checked. Check the file again',
      );
    }
    await audit.record(tx, {
      organizationId: organization.id,
      actorId: user.id,
      action: 'import.previewed',
      resourceType: 'import_job',
      resourceId: job.id,
      metadata: {
        projectId: project.id,
        rows: summary.totalRows,
        rowsWithErrors: summary.rowsWithErrors,
        rowsWithWarnings: summary.rowsWithWarnings,
        canImport: summary.canImport,
      },
    });
  });

  const fresh = await repo.findJob(organization.id, project.id, job.id);
  if (!fresh) throw notFound();
  return {
    job: await toDto(ctx, project.id, fresh),
    problems: pageOf(kept, { page: 1, severity: 'all' }, summary.problemsTruncated),
  };
}

function pageOf(
  rows: ImportRowProblemsDto[],
  query: ImportProblemsQuery,
  truncated: boolean,
): ImportProblemsPageDto {
  const wanted = rows.filter((r) =>
    query.severity === 'all'
      ? true
      : query.severity === 'error'
        ? r.problems.some((p) => p.severity === 'error')
        : r.problems.every((p) => p.severity === 'warning'),
  );
  const start = (query.page - 1) * IMPORT_PROBLEMS_PAGE_SIZE;
  return {
    rows: wanted.slice(start, start + IMPORT_PROBLEMS_PAGE_SIZE),
    page: query.page,
    pageSize: IMPORT_PROBLEMS_PAGE_SIZE,
    total: wanted.length,
    truncated,
  };
}

export async function problems(
  ctx: OrgContext,
  projectId: string,
  jobId: string,
  query: ImportProblemsQuery,
) {
  const { job } = await loadJob(ctx, projectId, jobId);
  const summary = readJson<ImportPreviewSummaryDto>(job.previewSummary);
  if (!summary) {
    throw new AppError(409, 'IMPORT_NOT_CHECKED', 'Check the file first to see its problems');
  }
  const rows = readJson<ImportRowProblemsDto[]>(job.previewProblems) ?? [];
  return pageOf(rows, query, summary.problemsTruncated);
}

// ---------- Delete ----------

export async function remove(ctx: OrgContext, projectId: string, jobId: string) {
  const { project, job } = await loadJob(ctx, projectId, jobId, { allowExpired: true, allowRun: true });
  const deleted = await repo.deleteJob(ctx.organization.id, job.id);
  if (deleted.count !== 1) {
    // Past the drafts this job knows (the next job's statuses) a draft is not deleted here.
    throw new AppError(409, 'IMPORT_NOT_DELETABLE', 'This import can no longer be deleted');
  }
  if (job.storageKey) await getStorage().remove(job.storageKey).catch(() => undefined);
  return { deleted: true, projectId: project.id };
}
