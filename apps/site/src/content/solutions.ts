import type { features, solutions } from './routes';
import type { Page } from './features';

const s = (
  headline: string,
  problem: string,
  ids: (keyof typeof features)[],
  uses: string[],
): Page => ({
  headline,
  problem,
  uses,
  related: ids,
  points: [],
  intro: 'One connected workspace to plan, assign and follow your team’s work.',
});

export const solutionPages: Record<keyof typeof solutions, Page> = {
  'software-development': s(
    'Ship with everyone on the same page.',
    'Features, bugs and releases are tracked in different places.',
    ['issue-tracking', 'task-management', 'workflow-management'],
    ['Sprint planning', 'Bug triage', 'Release checklists'],
  ),
  startups: s(
    'Move fast without losing track.',
    'Priorities change quickly and ownership gets blurry.',
    ['task-management', 'project-management', 'accountability'],
    ['Launch plans', 'Founder priorities', 'Weekly goals'],
  ),
  marketing: s(
    'Take campaigns from draft to publish.',
    'Deadlines, drafts and approvals are spread across threads.',
    ['workflow-management', 'team-collaboration', 'project-management'],
    ['Campaign calendars', 'Content approval', 'Launch coordination'],
  ),
  'product-teams': s(
    'Turn priorities into delivered work.',
    'Roadmap decisions don’t clearly connect to tasks.',
    ['project-management', 'analytics', 'issue-tracking'],
    ['Roadmap delivery', 'Feedback intake', 'Release reviews'],
  ),
  operations: s(
    'Make recurring work visible.',
    'Routine responsibilities depend on memory.',
    ['accountability', 'workflow-management', 'issue-tracking'],
    ['Internal requests', 'Process checklists', 'Vendor follow-ups'],
  ),
  'remote-teams': s(
    'Stay aligned across places and hours.',
    'Status is only known after another meeting.',
    ['team-collaboration', 'accountability', 'task-management'],
    ['Async updates', 'Handovers', 'Shared priorities'],
  ),
  agencies: s(
    'Keep client work separate and clear.',
    'Many clients compete for the same people.',
    ['project-management', 'team-workload', 'analytics'],
    ['Client projects', 'Capacity planning', 'Delivery reviews'],
  ),
  'small-businesses': s(
    'One simple place for the team’s work.',
    'Work is tracked in spreadsheets and chat.',
    ['task-management', 'team-workload', 'accountability'],
    ['Daily tasks', 'Customer follow-ups', 'Small projects'],
  ),
  enterprise: s(
    'Give many teams a shared view.',
    'Each department reports progress its own way.',
    ['analytics', 'workflow-management', 'accountability'],
    ['Cross-team projects', 'Department reviews', 'Ownership tracking'],
  ),
};
