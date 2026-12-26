import { assertWithinLimit } from '../billing/billing.service';
import type { Prisma } from '@prisma/client';
import type {
  CreateProjectFromTemplateInput,
  CreatedFromProjectTemplateDto,
  IssueTemplateNodeDto,
  ProjectTemplateWarning,
} from '@work/shared';
import { shiftDate } from '@work/shared';
import { AppError } from '../../lib/errors';
import { logger } from '../../lib/logger';
import { prisma } from '../../lib/prisma';
import type { OrgContext } from '../../middleware/organization';
import * as audit from '../audit/audit.service';
import * as issueTemplatesRepo from '../issue-templates/issue-templates.repository';
import { treeOf } from '../issue-templates/issue-templates.service';
import { createIssuesFromTemplate } from '../issue-templates/issue-templates.use.service';
import * as notify from '../notifications/notifications.events';
import * as projects from '../projects/projects.service';
import * as repo from './project-templates.repository';
import * as service from './project-templates.service';

type Db = Prisma.TransactionClient;

const toDate = (v: string) => new Date(`${v}T00:00:00.000Z`);

function fieldIdsOf(node: IssueTemplateNodeDto, out = new Set<string>()) {
  for (const id of Object.keys(node.customFields)) out.add(id);
  for (const child of node.children) fieldIdsOf(child, out);
  return out;
}

const missingMessage = (templateName: string, names: string[]) =>
  `The issue template “${templateName}” needs ${names.join(', ')}, which the new project does not have. It was skipped`;

/**
 * Makes a project from a template with one call, and leaves nothing half made.
 *
 * Why this is not one transaction. `projects.service.create` opens its own transaction and the
 * issue template function reads the project and its custom fields through the shared client, so
 * both need the project and its field links to be COMMITTED before they can work. The steps are:
 *
 *   1. Work out everything that can be known without writing: the parts that were deleted, and the
 *      issue templates that need a required field the new project will not have (warnings).
 *   2. Create the project with the normal create service (its own transaction, its own checks, the
 *      creator becomes owner exactly as for a normal create). A refusal here (taken key, no right)
 *      leaves nothing behind, as it always did.
 *   3. One transaction: the review and testing switches, the milestones, the field links.
 *   4. One transaction: every starter issue template through createIssuesFromTemplate(..., tx), and
 *      the `project_template.used` audit entry. Any error other than the two it reports as
 *      warnings rolls the whole transaction back.
 *   5. If step 3 or 4 fails, the project is removed again (with its milestones, links and the log
 *      entry its creation wrote) and the original error is thrown.
 *
 * Between steps 2 and 5 an empty project exists for a short time. If the process dies in that
 * window the empty project stays; it is a normal, working, empty project (see decisions.md).
 */
export async function createProject(
  ctx: OrgContext,
  templateId: string,
  input: CreateProjectFromTemplateInput,
): Promise<CreatedFromProjectTemplateDto> {
  const { organization, user } = ctx;
  const orgId = organization.id;
  await assertWithinLimit(orgId, 'projects');

  // ----- 1. Plan.
  const row = await service.load(ctx, templateId);
  const dto = await service.toDto(ctx, row);
  const warnings: ProjectTemplateWarning[] = [...dto.warnings];

  const fieldDefs = await repo.fieldsByIds(
    orgId,
    dto.fields.map((f) => f.id),
  );
  const toLink = fieldDefs.filter((f) => f.scope === 'projects').map((f) => f.id);
  const applicable = new Set([...(await repo.organizationFieldIds(orgId)), ...toLink]);

  const starters: { id: string; name: string }[] = [];
  for (const starter of dto.issueTemplates) {
    const issueRow = await issueTemplatesRepo.findLive(orgId, starter.id);
    if (!issueRow) {
      warnings.push({
        kind: 'issue_template',
        id: starter.id,
        name: starter.name,
        reason: 'deleted',
        message: `The issue template “${starter.name}” was deleted and is skipped`,
      });
      continue;
    }
    const used = [...fieldIdsOf(treeOf(issueRow))];
    const defs = await repo.fieldsByIds(orgId, used);
    const missing = defs
      .filter((d) => !d.deletedAt && d.required && !applicable.has(d.id))
      .map((d) => d.name);
    if (missing.length > 0) {
      warnings.push({
        kind: 'issue_template',
        id: starter.id,
        name: starter.name,
        reason: 'required_fields',
        missingFields: missing,
        message: missingMessage(starter.name, missing),
      });
      continue;
    }
    starters.push({ id: starter.id, name: starter.name });
  }

  // ----- 2. The project, by the normal create service.
  const created = await projects.create(ctx, {
    key: input.key,
    name: input.name,
    description: input.description ?? null,
    visibility: input.visibility ?? row.visibility,
    priority: input.priority,
    status: input.status,
    startDate: input.startDate,
    targetDate: input.targetDate ?? null,
    ownerId: input.ownerId,
    managerId: input.managerId ?? null,
  });
  const projectId = created.id;

  const issueKeys: string[] = [];
  const outboxIds: string[] = [];
  try {
    // ----- 3. Switches, milestones, field links.
    await prisma.$transaction(async (tx: Db) => {
      await repo.setProjectStages(
        orgId,
        projectId,
        { reviewRequired: row.reviewRequired, testingRequired: row.testingRequired },
        tx,
      );
      await repo.createProjectMilestones(
        orgId,
        projectId,
        row.milestones.map((m) => ({
          name: m.name,
          description: m.description,
          dueDate: m.dueOffsetDays === null ? null : toDate(shiftDate(input.startDate, m.dueOffsetDays)),
        })),
        tx,
      );
      await repo.linkFieldsToProject(orgId, projectId, toLink, tx);
    });

    // ----- 4. Starter issues and the audit entry.
    await prisma.$transaction(async (tx: Db) => {
      let usedTemplates = 0;
      for (const starter of starters) {
        try {
          const made = await createIssuesFromTemplate(
            {
              organizationId: orgId,
              templateId: starter.id,
              actorUserId: user.id,
              projectId,
            },
            tx,
          );
          issueKeys.push(...made.keys);
          outboxIds.push(...made.outboxIds);
          usedTemplates += 1;
        } catch (err) {
          const warning = warningFor(starter, err);
          if (!warning) throw err;
          warnings.push(warning);
        }
      }
      await audit.record(tx, {
        organizationId: orgId,
        actorId: user.id,
        action: 'project_template.used',
        resourceType: 'project_template',
        resourceId: row.id,
        // Counts and the new project's id only. Never names, titles or descriptions.
        metadata: {
          projectId,
          milestones: row.milestones.length,
          fields: toLink.length,
          issues: issueKeys.length,
          issueTemplates: usedTemplates,
          skipped: warnings.length,
        },
      });
    });
  } catch (err) {
    await discard(orgId, projectId);
    throw err;
  }

  // The commit is done; telling the queue is best effort. A missed hand-off is covered by the sweep.
  try {
    await notify.relayEvents(outboxIds);
  } catch (err) {
    logger.warn({ err }, 'could not relay events for a project made from a template');
  }

  return { project: await projects.get(ctx, projectId), issueKeys, warnings };
}

/** The two answers of the issue template function that are reported instead of failing. */
function warningFor(
  starter: { id: string; name: string },
  err: unknown,
): ProjectTemplateWarning | null {
  if (!(err instanceof AppError)) return null;
  if (err.code === 'TEMPLATE_NOT_FOUND') {
    return {
      kind: 'issue_template',
      id: starter.id,
      name: starter.name,
      reason: 'not_available',
      message: `The issue template “${starter.name}” is no longer available for new projects. It was skipped`,
    };
  }
  if (err.code === 'CUSTOM_FIELD_REQUIRED') {
    // The messages read "<name> is required", one per missing field.
    const names = Object.values(err.errors ?? {})
      .flat()
      .map((m) => m.replace(/ is required$/, ''));
    return {
      kind: 'issue_template',
      id: starter.id,
      name: starter.name,
      reason: 'required_fields',
      missingFields: names,
      message: missingMessage(starter.name, names),
    };
  }
  return null;
}

/** Takes an unfinished project away again. A failure here is logged; the first error still wins. */
async function discard(organizationId: string, projectId: string) {
  try {
    await repo.removeUnfinishedProject(organizationId, projectId);
  } catch (err) {
    logger.error(
      { err, organizationId, projectId },
      'could not remove a project that was not finished; remove it by hand',
    );
  }
}
