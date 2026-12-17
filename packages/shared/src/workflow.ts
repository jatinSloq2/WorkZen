import { z } from 'zod';
import type { StatusCategory } from './issues';

/**
 * Workflow rules (project.md v2, section 8). The rules live in the database as transition rows;
 * this file holds what the API and the web app both need: the default rows, the reason limit and
 * the pure function that works out which moves a project really allows.
 */

export const MAX_TRANSITION_REASON = 500;

/**
 * The default allowed moves, by status category. Keep in step with the seed in the
 * `workflow_rules` migration. A move back needs a reason (review or testing sends work back, or a
 * finished issue is reopened). Forward moves are single steps; Done is only reached from Testing,
 * or from In Review / In Progress when a project turns those stages off (see `resolveMoves`).
 */
export const DEFAULT_TRANSITIONS: {
  from: StatusCategory;
  to: StatusCategory;
  requiresReason: boolean;
}[] = [
  { from: 'backlog', to: 'todo', requiresReason: false },
  { from: 'todo', to: 'backlog', requiresReason: false },
  { from: 'todo', to: 'in_progress', requiresReason: false },
  { from: 'in_progress', to: 'todo', requiresReason: false },
  { from: 'in_progress', to: 'in_review', requiresReason: false },
  { from: 'in_review', to: 'in_progress', requiresReason: true },
  { from: 'in_review', to: 'testing', requiresReason: false },
  { from: 'testing', to: 'in_progress', requiresReason: true },
  { from: 'testing', to: 'done', requiresReason: false },
  { from: 'done', to: 'in_progress', requiresReason: true },
];

export const transitionReasonSchema = z
  .string()
  .trim()
  .min(1, 'Give a reason')
  .max(MAX_TRANSITION_REASON, `Use ${MAX_TRANSITION_REASON} characters or fewer`);

// ---------- Rules engine ----------

export type RuleStatus = { id: string; category: StatusCategory; position: number };
export type RuleTransition = { fromStatusId: string; toStatusId: string; requiresReason: boolean };
export type ProjectStages = { reviewRequired: boolean; testingRequired: boolean };

/** A move that is allowed, from one status to another. */
export type AllowedMove = { fromStatusId: string; toStatusId: string; requiresReason: boolean };

/** The categories a project skips: stages it has turned off. */
export function skippedCategories(stages: ProjectStages): Set<StatusCategory> {
  const skipped = new Set<StatusCategory>();
  if (!stages.reviewRequired) skipped.add('in_review');
  if (!stages.testingRequired) skipped.add('testing');
  return skipped;
}

/**
 * The moves a project allows. Starts from the workflow's transition rows, then applies the
 * project's switches:
 *
 * - A skipped stage (review or testing turned off) cannot be entered.
 * - Work reaches the next stage through it instead: if A → X and X → B exist and X is skipped, A → B
 *   is allowed. Chains of skipped stages bridge too (In Review and Testing both off).
 * - Moves OUT of a skipped stage stay allowed, so an issue already sitting there is not stranded.
 *   A bridge keeps `requiresReason` of the step into the skipped stage and of the step out of it.
 */
export function resolveMoves(
  statuses: RuleStatus[],
  transitions: RuleTransition[],
  stages: ProjectStages,
): AllowedMove[] {
  const skipped = skippedCategories(stages);
  const byId = new Map(statuses.map((s) => [s.id, s]));
  const isSkipped = (id: string) => {
    const s = byId.get(id);
    return s ? skipped.has(s.category) : false;
  };

  const out = new Map<string, RuleTransition[]>();
  for (const t of transitions) {
    if (!byId.has(t.fromStatusId) || !byId.has(t.toStatusId)) continue;
    const list = out.get(t.fromStatusId) ?? [];
    list.push(t);
    out.set(t.fromStatusId, list);
  }

  const moves = new Map<string, AllowedMove>();
  const add = (m: AllowedMove) => {
    const key = `${m.fromStatusId}>${m.toStatusId}`;
    const existing = moves.get(key);
    // Keep the stricter rule when two routes lead to the same pair.
    if (!existing || (m.requiresReason && !existing.requiresReason)) moves.set(key, m);
  };

  for (const from of statuses) {
    // Walk from `from`; pass through skipped statuses, stop at the first kept one.
    const seen = new Set<string>([from.id]);
    const walk = (id: string, reason: boolean) => {
      for (const t of out.get(id) ?? []) {
        const needs = reason || t.requiresReason;
        if (isSkipped(t.toStatusId)) {
          if (seen.has(t.toStatusId)) continue;
          seen.add(t.toStatusId);
          walk(t.toStatusId, needs);
        } else if (t.toStatusId !== from.id) {
          add({ fromStatusId: from.id, toStatusId: t.toStatusId, requiresReason: needs });
        }
      }
    };
    walk(from.id, false);
  }
  return [...moves.values()];
}

export type MoveCheck =
  | { ok: true; requiresReason: boolean }
  | { ok: false; code: 'SAME_STATUS' | 'STAGE_SKIPPED' | 'TRANSITION_NOT_ALLOWED'; message: string };

/** Whether an issue in `from` may move to `to` in a project with these stages. */
export function checkMove(
  statuses: RuleStatus[],
  transitions: RuleTransition[],
  stages: ProjectStages,
  from: RuleStatus,
  to: RuleStatus,
  names: Record<string, string>,
): MoveCheck {
  if (from.id === to.id) {
    return { ok: false, code: 'SAME_STATUS', message: 'The issue is already in this status' };
  }
  if (skippedCategories(stages).has(to.category)) {
    const stage = to.category === 'in_review' ? 'review' : 'testing';
    return {
      ok: false,
      code: 'STAGE_SKIPPED',
      message: `This project does not use ${stage}. Move the issue to the next stage instead`,
    };
  }
  const move = resolveMoves(statuses, transitions, stages).find(
    (m) => m.fromStatusId === from.id && m.toStatusId === to.id,
  );
  if (!move) {
    return {
      ok: false,
      code: 'TRANSITION_NOT_ALLOWED',
      message: `${names[from.id] ?? 'This status'} cannot move straight to ${names[to.id] ?? 'that status'}`,
    };
  }
  return { ok: true, requiresReason: move.requiresReason };
}

/** True when the move goes toward Done: the target sits after the current status in the workflow. */
export const movesForward = (from: RuleStatus, to: RuleStatus) => to.position > from.position;

// ---------- Overdue ----------

/**
 * Overdue is a view of the due date, never a status. `today` is the calendar date in the
 * workspace's time zone ("YYYY-MM-DD", see `todayIn`), `due` is a date-only string. A done issue
 * is never overdue. Comparing the two date strings is exact because both are YYYY-MM-DD.
 */
export const isOverdue = (due: string | null, category: StatusCategory, today: string) =>
  due !== null && due < today && category !== 'done';

// ---------- Responses ----------

export type WorkflowStatusDto = {
  id: string;
  name: string;
  category: StatusCategory;
  position: number;
};

export type WorkflowMoveDto = AllowedMove;

/** What the board needs to draw columns and to refuse impossible drops before asking the server. */
export type ProjectWorkflowDto = {
  statuses: WorkflowStatusDto[];
  /** The moves this project allows, after review and testing switches. The server still checks. */
  moves: WorkflowMoveDto[];
  reviewRequired: boolean;
  testingRequired: boolean;
};

export type IssueStatusHistoryDto = {
  id: string;
  from: { id: string; name: string; category: StatusCategory } | null;
  to: { id: string; name: string; category: StatusCategory };
  actor: { id: string; name: string } | null;
  reason: string | null;
  createdAt: string;
};

/** The payload of an `issue.status_changed` outbox event. Phase 8 turns it into notifications. */
export type IssueStatusChangedEvent = {
  issueId: string;
  key: string;
  title: string;
  projectId: string;
  from: { id: string; name: string };
  to: { id: string; name: string };
  actorUserId: string;
  reason: string | null;
  /** People to tell, as organization member ids, without the actor. Phase 8 decides who gets what. */
  assigneeId: string | null;
  reporterId: string | null;
  reviewerId: string | null;
};

export const OUTBOX_ISSUE_STATUS_CHANGED = 'issue.status_changed';
