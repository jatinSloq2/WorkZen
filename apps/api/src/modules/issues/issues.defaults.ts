import type { Prisma } from '@prisma/client';
import type { StatusCategory } from '@work/shared';
import { DEFAULT_TRANSITIONS } from '@work/shared';

type Db = Prisma.TransactionClient;

/** The issue types every workspace starts with. The icon is a key the web app draws. */
export const DEFAULT_ISSUE_TYPES = [
  { name: 'Task', icon: 'task' },
  { name: 'Bug', icon: 'bug' },
  { name: 'Feature', icon: 'feature' },
  { name: 'Improvement', icon: 'improvement' },
  /** Phase 6. The top of the hierarchy: it holds stories and tasks, which hold subtasks. */
  { name: 'Epic', icon: 'epic' },
] as const;

/** project.md section 8: Backlog → To Do → In Progress → In Review → Testing → Done. */
export const DEFAULT_STATUSES: { name: string; category: StatusCategory }[] = [
  { name: 'Backlog', category: 'backlog' },
  { name: 'To Do', category: 'todo' },
  { name: 'In Progress', category: 'in_progress' },
  { name: 'In Review', category: 'in_review' },
  { name: 'Testing', category: 'testing' },
  { name: 'Done', category: 'done' },
];

/**
 * Gives a new workspace its issue types and its default workflow. Runs in the transaction that
 * creates the workspace. Workspaces that existed before Phase 5 get the same rows from the
 * migration, so every workspace has them.
 */
export async function seedIssueDefaults(db: Db, organizationId: string) {
  await db.issueType.createMany({
    data: DEFAULT_ISSUE_TYPES.map((t, position) => ({ organizationId, ...t, position })),
  });
  const workflow = await db.workflow.create({
    data: { organizationId, name: 'Default', isDefault: true },
  });
  await db.issueStatus.createMany({
    data: DEFAULT_STATUSES.map((s, position) => ({
      organizationId,
      workflowId: workflow.id,
      ...s,
      position,
    })),
  });
  // The allowed moves are data too. Keep in step with the workflow_rules migration.
  const statuses = await db.issueStatus.findMany({
    where: { organizationId, workflowId: workflow.id },
    select: { id: true, category: true },
  });
  const idOf = (category: StatusCategory) => statuses.find((s) => s.category === category)?.id;
  await db.workflowTransition.createMany({
    data: DEFAULT_TRANSITIONS.flatMap((t) => {
      const fromStatusId = idOf(t.from);
      const toStatusId = idOf(t.to);
      return fromStatusId && toStatusId
        ? [
            {
              organizationId,
              workflowId: workflow.id,
              fromStatusId,
              toStatusId,
              requiresReason: t.requiresReason,
            },
          ]
        : [];
    }),
  });
}
