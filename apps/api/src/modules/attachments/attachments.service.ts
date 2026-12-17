import { randomUUID } from 'node:crypto';
import {
  ATTACHMENTS_PER_ISSUE,
  ATTACHMENT_IMAGE_TYPES,
  ATTACHMENT_MAX_BYTES,
  ATTACHMENT_TYPES,
  can,
  issueKey,
  scopeFor,
  type AttachmentDto,
  type AttachmentLinkDto,
} from '@work/shared';
import { AppError } from '../../lib/errors';
import { getStorage } from '../../lib/storage';
import { prisma } from '../../lib/prisma';
import type { OrgContext } from '../../middleware/organization';
import * as audit from '../audit/audit.service';
import type { IssueRow } from '../issues/issues.repository';
import * as issues from '../issues/issues.service';
import { allowedType, cleanFilename, contentMatches, extensionOf } from './file-types';
import * as repo from './attachments.repository';

/** How long a signed link works. Long enough to load a page, short enough that a copy is useless. */
const LINK_SECONDS = 300;

const notFound = () => new AppError(404, 'ATTACHMENT_NOT_FOUND', 'Attachment not found');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function loadForWrite(ctx: OrgContext, issueRef: string) {
  const row = await issues.loadVisible(ctx, issueRef);
  if (!can(ctx.membership.role, 'attachments.upload')) throw issues.forbidden();
  if (row.project.archivedAt) throw issues.archivedError();
  if (row.mergedIntoId) throw issues.mergedError();
  return row;
}

function mayModerate(ctx: OrgContext, project: IssueRow['project']) {
  const scope = scopeFor(ctx.membership.role, 'attachments.moderate');
  if (scope === 'all') return true;
  if (scope === 'own') return issues.runsProject(ctx, project);
  return false;
}

const isImage = (type: string) => (ATTACHMENT_IMAGE_TYPES as readonly string[]).includes(type);

function toDto(ctx: OrgContext, issue: IssueRow, a: repo.AttachmentRow): AttachmentDto {
  const frozen = issue.project.archivedAt !== null || issue.mergedIntoId !== null;
  return {
    id: a.id,
    issueId: a.issueId,
    filename: a.filename,
    contentType: a.contentType,
    size: a.size,
    isImage: isImage(a.contentType),
    uploadedBy: a.uploadedBy ? { id: a.uploadedBy.id, name: a.uploadedBy.user.name } : null,
    createdAt: a.createdAt.toISOString(),
    canDelete:
      !frozen &&
      can(ctx.membership.role, 'attachments.upload') &&
      (a.uploadedById === ctx.membership.id || mayModerate(ctx, issue.project)),
  };
}

export async function list(ctx: OrgContext, issueRef: string) {
  const issue = await issues.loadVisible(ctx, issueRef);
  const rows = await repo.listLive(ctx.organization.id, issue.id);
  return rows.map((r) => toDto(ctx, issue, r));
}

/**
 * Stores a file. The type is judged three ways, because each one alone is only a claim: the
 * declared content type must be allowed, the file name's extension must fit it, and the first
 * bytes of the file must look like it.
 */
export async function upload(
  ctx: OrgContext,
  issueRef: string,
  input: { filename: string; contentType: string | undefined; body: unknown },
): Promise<AttachmentDto> {
  const { organization, membership, user } = ctx;
  const issue = await loadForWrite(ctx, issueRef);

  const type = allowedType(input.contentType);
  if (!type) {
    throw new AppError(415, 'UNSUPPORTED_FILE_TYPE', 'That kind of file cannot be attached. Images, PDFs, text, CSV, Office files and zip files can.');
  }
  const body = input.body;
  if (!Buffer.isBuffer(body) || body.length === 0) {
    throw new AppError(422, 'EMPTY_FILE', 'The file is empty');
  }
  if (body.length > ATTACHMENT_MAX_BYTES) {
    throw new AppError(413, 'FILE_TOO_LARGE', `Files can be up to ${ATTACHMENT_MAX_BYTES / (1024 * 1024)} MB`);
  }
  const filename = cleanFilename(input.filename);
  const allowedExtensions: readonly string[] = ATTACHMENT_TYPES[type];
  if (!allowedExtensions.includes(extensionOf(filename))) {
    throw new AppError(415, 'FILE_EXTENSION_MISMATCH', `A ${type} file should end in .${allowedExtensions[0]}`);
  }
  if (!contentMatches(type, body)) {
    throw new AppError(415, 'FILE_CONTENT_MISMATCH', 'The file’s contents do not match its type');
  }
  if ((await repo.countLive(organization.id, issue.id)) >= ATTACHMENTS_PER_ISSUE) {
    throw new AppError(409, 'TOO_MANY_ATTACHMENTS', `An issue can have up to ${ATTACHMENTS_PER_ISSUE} files`);
  }

  // The key holds no user input, so a file name can never walk out of its folder.
  const storageKey = `orgs/${organization.id}/issues/${issue.id}/${randomUUID()}`;
  const storage = getStorage();
  await storage.put(storageKey, body, type);
  try {
    const row = await prisma.$transaction(async (tx) => {
      const created = await repo.create(
        {
          organizationId: organization.id,
          issueId: issue.id,
          uploadedById: membership.id,
          filename,
          contentType: type,
          size: body.length,
          storageKey,
        },
        tx,
      );
      await audit.record(tx, {
        organizationId: organization.id,
        actorId: user.id,
        action: 'attachment.added',
        resourceType: 'issue',
        resourceId: issue.id,
        metadata: {
          key: issueKey(issue.project.key, issue.number),
          filename,
          size: body.length,
          attachmentId: created.id,
        },
      });
      return created;
    });
    return toDto(ctx, issue, row);
  } catch (err) {
    await storage.remove(storageKey).catch(() => undefined);
    throw err;
  }
}

async function loadAttachment(ctx: OrgContext, issue: IssueRow, id: string) {
  if (!UUID.test(id)) throw notFound();
  const row = await repo.findLive(ctx.organization.id, issue.id, id);
  if (!row) throw notFound();
  return row;
}

/**
 * A short-lived signed link, made only after the caller is shown to be allowed to see the issue.
 * Images open in the page; everything else is sent as a download.
 */
export async function link(ctx: OrgContext, issueRef: string, id: string): Promise<AttachmentLinkDto> {
  const issue = await issues.loadVisible(ctx, issueRef);
  const row = await loadAttachment(ctx, issue, id);
  const signed = await getStorage().signedGetUrl(row.storageKey, {
    filename: row.filename,
    contentType: row.contentType,
    inline: isImage(row.contentType),
    expiresInSeconds: LINK_SECONDS,
  });
  return { url: signed.url, expiresAt: signed.expiresAt.toISOString() };
}

export async function remove(ctx: OrgContext, issueRef: string, id: string) {
  const { organization, membership, user } = ctx;
  const issue = await loadForWrite(ctx, issueRef);
  const row = await loadAttachment(ctx, issue, id);
  if (row.uploadedById !== membership.id && !mayModerate(ctx, issue.project)) {
    throw issues.forbidden();
  }
  await prisma.$transaction(async (tx) => {
    const done = await repo.softDelete(organization.id, row.id, membership.id, tx);
    if (done.count !== 1) throw notFound();
    await audit.record(tx, {
      organizationId: organization.id,
      actorId: user.id,
      action: 'attachment.deleted',
      resourceType: 'issue',
      resourceId: issue.id,
      metadata: {
        key: issueKey(issue.project.key, issue.number),
        filename: row.filename,
        attachmentId: row.id,
        moderated: row.uploadedById !== membership.id,
      },
    });
  });
  // The stored object stays. A merge may have copied this row onto another issue, and the same
  // object backs both. Removing objects nobody points at is a sweep for later (docs/decisions.md).
}
