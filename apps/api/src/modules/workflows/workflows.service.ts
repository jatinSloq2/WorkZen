import type { Prisma } from '@prisma/client';
import type { ProjectWorkflowDto } from '@work/shared';
import { checkMove, movesForward, resolveMoves } from '@work/shared';
import { AppError, fieldError } from '../../lib/errors';
import { prisma } from '../../lib/prisma';
import type { OrgContext } from '../../middleware/organization';
import * as projectsRepo from '../projects/projects.repository';
import { visibleTo as visibleProjectsTo } from '../projects/projects.service';
import { hasOpenBlocker } from './workflows.hooks';
import * as repo from './workflows.repository';

type Db = Prisma.TransactionClient;

export type WorkflowRules = Awaited<ReturnType<typeof loadRules>>;

/** The statuses and allowed moves of the workspace workflow. */
export async function loadRules(organizationId: string, db: Db = prisma) {
  const workflowId = await repo.defaultWorkflowId(organizationId, db);
  if (!workflowId) {
    throw new AppError(500, 'ISSUE_SETUP_MISSING', 'This workspace has no workflow set up');
  }
  const [statuses, transitions] = await Promise.all([
    repo.listStatuses(organizationId, workflowId, db),
    repo.listTransitions(organizationId, workflowId, db),
  ]);
  return { workflowId, statuses, transitions };
}

type Stages = { reviewRequired: boolean; testingRequired: boolean };

/** Board data: columns, the moves this project allows and its stage switches. */
export async function forProject(ctx: OrgContext, projectId: string): Promise<ProjectWorkflowDto> {
  const project = await projectsRepo.findVisible(
    ctx.organization.id,
    projectId,
    visibleProjectsTo(ctx),
  );
  // A private project the caller cannot see answers like one that does not exist.
  if (!project) throw new AppError(404, 'PROJECT_NOT_FOUND', 'Project not found');
  const rules = await loadRules(ctx.organization.id);
  return {
    statuses: rules.statuses,
    moves: resolveMoves(rules.statuses, rules.transitions, project),
    reviewRequired: project.reviewRequired,
    testingRequired: project.testingRequired,
  };
}

export type MoveRequest = {
  organizationId: string;
  issue: { id: string; key: string; statusId: string };
  project: Stages;
  targetStatusId: string;
  reason: string | undefined;
};

/**
 * Every rule about WHETHER an issue may change status, in one place. The single and the bulk route
 * both reach it through `applyTransition`. Throws a 409 (or a 422 for a missing reason) that names
 * the rule. Returns the statuses and the reason to store.
 *
 * Order: the move exists in the workflow → a reason where one is required → the issue is not
 * blocked → review approval for Done. Phase 6 rules (open children, required custom fields) run
 * after this, in `applyTransition`.
 */
export async function assertMoveAllowed(req: MoveRequest, db: Db = prisma) {
  const rules = await loadRules(req.organizationId, db);
  const target = rules.statuses.find((s) => s.id === req.targetStatusId);
  if (!target) throw fieldError(422, 'VALIDATION_FAILED', 'statusId', 'Choose a status');
  const from = rules.statuses.find((s) => s.id === req.issue.statusId);
  if (!from) throw new AppError(409, 'STATUS_UNKNOWN', 'This issue is in a status that no longer exists');

  const names = Object.fromEntries(rules.statuses.map((s) => [s.id, s.name]));
  const check = checkMove(rules.statuses, rules.transitions, req.project, from, target, names);
  if (!check.ok) throw fieldError(409, check.code, 'statusId', check.message);

  const reason = req.reason?.trim() || undefined;
  if (check.requiresReason && !reason) {
    throw fieldError(
      422,
      'REASON_REQUIRED',
      'reason',
      `Give a reason for moving ${req.issue.key} back to ${target.name}`,
    );
  }

  if (movesForward(from, target) && (await hasOpenBlocker(req.organizationId, req.issue.id, db))) {
    throw fieldError(
      409,
      'ISSUE_BLOCKED',
      'statusId',
      `${req.issue.key} is blocked. Resolve the blocker before moving it forward`,
    );
  }

  if (target.category === 'done' && req.project.reviewRequired) {
    if (!(await hasCurrentApproval(req.organizationId, req.issue.id, db))) {
      throw fieldError(
        409,
        'APPROVAL_REQUIRED',
        'statusId',
        `${req.issue.key} needs an approval before it can be Done`,
      );
    }
  }
  return { from, target, reason: reason ?? null };
}

/** An approval counts until the work goes back to In Progress. Then it has to be approved again. */
export async function hasCurrentApproval(organizationId: string, issueId: string, db: Db) {
  const approved = await repo.latestApproval(organizationId, issueId, db);
  if (!approved) return false;
  const reworked = await repo.lastEnteredInProgress(organizationId, issueId, db);
  return reworked === null || approved > reworked;
}
