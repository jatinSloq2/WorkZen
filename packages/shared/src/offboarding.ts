import { z } from 'zod';

// Phase 13B: member offboarding. One careful action: preview what the person holds, then hand it
// over and remove them in one transaction. Nothing is deleted: history keeps its author.

const id = z.string().uuid();

/** The longest list the preview shows per project. The count is always exact. */
export const OFFBOARDING_LIST_LIMIT = 50;
/** More open issues than this cannot be handed over in one transaction. Hand some over first. */
export const OFFBOARDING_MAX_ISSUES = 500;

export type OffboardingIssueDto = { id: string; key: string; title: string; status: string };

export type OffboardingProjectIssuesDto = {
  project: { id: string; key: string; name: string };
  /** Exact, even when `issues` is cut at `OFFBOARDING_LIST_LIMIT`. */
  count: number;
  issues: OffboardingIssueDto[];
};

export type OffboardingRunDto = {
  id: string;
  key: string;
  name: string;
  /** Which of the two roles the person holds in this project. */
  roles: ('owner' | 'manager')[];
};

export type OffboardingPreviewDto = {
  member: { id: string; name: string; role: string };
  /** Open issues assigned to the person, in projects the caller may open, by project. */
  issues: {
    total: number;
    projects: OffboardingProjectIssuesDto[];
    /** Open issues in private projects the caller cannot open: counted, never listed. */
    hidden: number;
    /** Open issues in archived projects. They cannot be reassigned and become unassigned. */
    archived: number;
  };
  /** Issues where the person is the one asked to review, and the request is still pending. */
  reviews: {
    total: number;
    items: { issueId: string; key: string; title: string; projectId: string }[];
    hidden: number;
  };
  blockers: { total: number; items: { id: string; issueKey: string; title: string }[]; hidden: number };
  timer: { issueKey: string; title: string; startedAt: string } | null;
  timeOff: { requested: number; toDecide: number };
  /** Projects the person owns or manages. They block removal until each has a new runner. */
  projects: OffboardingRunDto[];
  teams: { id: string; name: string; lead: boolean }[];
  sessions: { active: number; otherWorkspaces: number };
  /** What would stop the action right now, in words. Empty means it can run once choices are made. */
  blockedBy: string[];
};

const reassignTarget = z.union([id, z.null()]);

/**
 * The choices. `issues.default` applies to every project that has no entry of its own: a member
 * id hands the work to that person, null leaves it unassigned. `reviews.to` is a member id, or
 * 'project_manager' for the manager of each issue's project (an issue whose project has no
 * manager falls back to the project owner).
 */
export const offboardInputSchema = z.object({
  issues: z
    .object({
      default: reassignTarget.optional(),
      perProject: z
        .array(z.object({ projectId: id, assigneeId: reassignTarget }))
        .max(500)
        .default([]),
    })
    .default({ perProject: [] }),
  reviews: z
    .object({ to: z.union([id, z.literal('project_manager')]) })
    .optional(),
  /** One new runner per project the person owns or manages. */
  projects: z
    .array(z.object({ projectId: id, newRunnerId: id }))
    .max(500)
    .default([]),
});
export type OffboardInput = z.infer<typeof offboardInputSchema>;

export type OffboardResultDto = {
  memberId: string;
  name: string;
  counts: {
    issuesReassigned: number;
    issuesUnassigned: number;
    reviewsReassigned: number;
    projectsHandedOver: number;
    timerStopped: boolean;
    timeOffCancelled: number;
    teamsLeft: number;
    sessionsRevoked: number;
  };
};
