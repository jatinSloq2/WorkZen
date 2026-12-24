import type { features } from './routes';

export type Page = {
  headline: string;
  intro: string;
  problem: string;
  points: [string, string][];
  uses: string[];
  related: (keyof typeof features)[];
};
const p = (
  headline: string,
  intro: string,
  problem: string,
  points: string,
  uses: string[],
  related: string,
): Page => ({
  headline,
  intro,
  problem,
  uses,
  points: points.split('|').map((x) => x.split(': ') as [string, string]),
  related: related.split(' ') as Page['related'],
});

export const featurePages: Record<keyof typeof features, Page> = {
  'project-management': p(
    'Keep every project in view.',
    'Organize projects, milestones and tasks in one workspace.',
    'Plans live in one tool and the actual work in another.',
    'Projects: Group related work in one place.|Milestones: Break delivery into clear checkpoints.|Progress: See how much is finished.',
    ['Planning a product release', 'Running a client project'],
    'task-management workflow-management analytics',
  ),
  'task-management': p(
    'Every task has an owner.',
    'Create, assign, prioritize and track work.',
    'Tasks get mentioned in chats and then forgotten.',
    'Assignment: Give each task a clear owner.|Priority: Show what comes first.|Status: Follow work to completion.',
    ['Sprint work', 'Weekly team commitments'],
    'project-management accountability issue-tracking',
  ),
  'team-collaboration': p(
    'Keep the conversation with the work.',
    'Discuss tasks where the context already is.',
    'Decisions get buried in separate message threads.',
    'Comments: Discuss a task in place.|Activity: See what changed.|Shared context: Bring new people up to speed.',
    ['Design feedback', 'Handovers between teammates'],
    'task-management accountability team-workload',
  ),
  'workflow-management': p(
    'Stages that match your team.',
    'Shape how work moves from idea to done.',
    'A fixed process rarely fits how a team really works.',
    'Stages: Name the steps work passes through.|Handoffs: Make the next owner clear.|Review: Check work before closing it.',
    ['Content approval', 'Release checks'],
    'project-management task-management issue-tracking',
  ),
  'team-workload': p(
    'See who has room.',
    'Understand how tasks are spread across people.',
    'One person is overloaded while another is waiting for work.',
    'Open work: Compare tasks by person.|Deadlines: Spot crowded weeks.|Rebalancing: Move work before it slips.',
    ['Weekly planning', 'Covering for leave'],
    'accountability analytics task-management',
  ),
  accountability: p(
    'Know what’s owned and what’s stuck.',
    'Keep ownership, deadlines and blockers visible.',
    'Problems surface only after the deadline has passed.',
    'Ownership: One name per responsibility.|Blockers: Raise what is holding work up.|Due dates: Keep commitments in sight.',
    ['Stand-ups', 'Cross-team dependencies'],
    'team-workload task-management analytics',
  ),
  analytics: p(
    'Progress you can check.',
    'Understand delivery trends and project health.',
    'Status reports take hours and are out of date by the meeting.',
    'Completion: Track finished against planned.|Trends: Compare periods.|Project health: Find work that needs attention.',
    ['Monthly reviews', 'Planning the next cycle'],
    'project-management team-workload accountability',
  ),
  'issue-tracking': p(
    'Follow every issue to the fix.',
    'Track bugs, requests and operational issues.',
    'Reported problems disappear without an answer.',
    'Capture: Record the issue with its details.|Triage: Set priority and owner.|Resolution: Track it until closed.',
    ['Bug reports', 'Internal requests'],
    'task-management workflow-management accountability',
  ),
};
