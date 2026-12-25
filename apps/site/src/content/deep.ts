import { glossary, playbooks } from './support';

const terms = `Acceptance criteria|Checks that show a task is finished, written so someone else can verify them.
Accountability|Knowing who answers for a result and raising problems early.
Activity log|A record of important changes in a workspace.
Assignee|The person named on a piece of work.
Attachment|A file kept with the task it belongs to.
Backlog|Work that is recorded but not yet scheduled.
Bug|Something behaving differently from what was intended.
Comment|A note or question attached to a task, so the context stays with it.
Custom field|An extra detail your team chooses to record, such as customer or cost centre.
Cycle time|How long work takes from being started to being finished.
Daily update|A short note on what moved, what is next and what is in the way.
Dependency|Work that cannot continue until something else happens.
Department|A part of the organisation that groups people or teams.
Due date|The day by which work is expected to be finished.
Export|A copy of your information taken out of the app.
Holiday calendar|The non-working days that planning should respect.
Import|Bringing existing items in, for example from a CSV file.
Invitation|A request for someone to join a workspace.
Label|A tag used to group and filter related work.
Lead time|How long it takes from a request arriving to it being delivered.
Mention|Naming a teammate in a comment to draw their attention.
Permission|What a person is allowed to see or do.
Priority|A signal of what should be picked up first.
Project|Related work with a shared goal, people and milestones.
Recurring work|Tasks created again on a schedule.
Retrospective|A short look back to choose one thing to improve.
Review|A check of finished work before it counts as done.
Role|A named set of permissions.
Scope|What is included in a piece of work, and what is not.
Template|A reusable starting structure for a project or task.
Time off|Recorded leave that affects who is available.
Timesheet|Time worked, gathered for a period.
Transition|A permitted move from one workflow stage to another.
Two-factor authentication|A second proof at sign-in, such as a code from an app.
Work in progress|Items that are started and not yet finished.
Workflow|The stages work moves through from start to finish.
Workload|How much open work each person is carrying.`;

export const allTerms: [string, string][] = [
  ...new Map([...glossary, ...terms.split('\n').map((l) => l.split('|') as [string, string])]),
].sort((a, b) => a[0].localeCompare(b[0]));

const more = `Meetings|Run a blocker stand-up|List only the items that cannot move, so the meeting stays short.|For each one, ask what would free it and who can do that.|Name one person to chase it and agree when to check again.|Take detailed problem solving outside the meeting.|End by confirming the names aloud.
Delivery|Prepare a release|Write what is included and what has been left out.|Have someone who did not build it try the main paths.|Update help pages and tell the people who will be asked questions.|Decide how to undo the change before you need to.|Check the result the next day.
Delivery|Recover a slipping date|Say early that the date is at risk and why.|List what is left, not what has been done.|Offer choices: less scope, a later date or more help.|Get a decision from the person who owns the outcome.|Update tasks so the plan matches the decision.
People|Hand over before leave|List open work with its current state and next step.|Name a new owner for anything with a date.|Link files and decisions instead of summarising from memory.|Walk the new owner through the risky items.|Say what can simply wait.
People|Rebalance a heavy week|Compare open work, dates and leave across the team.|Ask the busiest person what is taking the time.|Move, delay or drop something specific.|Tell anyone affected by the new date.|Look again in a few days.
Planning|Triage new requests|Set a fixed time to read what has arrived.|Ask for the problem if only a solution is described.|Accept, decline or ask for more detail in one pass.|Give accepted work an owner or a place in the queue.|Tell the requester what was decided.
Planning|Set up a new project|Write the goal in one sentence.|List what is out of scope.|Choose three to five milestones.|Invite only the people who need access.|Create the first week of tasks with owners.
Meetings|Hold a short retrospective|Gather what helped and what slowed the team.|Group similar points.|Choose one change to try.|Give the change an owner and a date.|Start the next retrospective by checking it.`;

export const allPlaybooks = [
  ...playbooks,
  ...more.split('\n').map((l) => l.split('|') as [string, string, ...string[]]),
];

export const startDetail: [string, string, string[]][] = [
  [
    'Create your workspace',
    'A workspace is the home for your people and work. Use your company or team name, so invitations are recognised.',
    [
      'Verify your email from the message sent to you.',
      'Turn on two-factor authentication early.',
      'Decide who else should be able to manage members.',
    ],
  ],
  [
    'Invite your people',
    'Start with the few who will use it this week. A small group finds problems faster than the whole company.',
    [
      'Give each person the access their job needs.',
      'Group people into teams.',
      'Tell them why you are trying this.',
    ],
  ],
  [
    'Add one real project',
    'Choose work that is happening now. A pretend project teaches very little and is soon abandoned.',
    [
      'Write the goal in the description.',
      'Add two or three milestones.',
      'Import existing items by CSV if you have them.',
    ],
  ],
  [
    'Give tasks an owner',
    'Five to ten tasks are enough to begin. Each should be small enough to finish within a few days.',
    [
      'Start titles with a verb.',
      'Say what done looks like.',
      'Add a date only where one really exists.',
    ],
  ],
  [
    'Agree your stages',
    'Stages describe where work is. Fewer stages are easier to keep accurate.',
    [
      'Begin with to do, in progress, review and done.',
      'Say what each one means.',
      'Add a stage only when it changes who acts.',
    ],
  ],
  [
    'Hold a first review',
    'After a week, spend half an hour looking at the work together and adjust how you use the tool.',
    [
      'What finished and what slipped?',
      'What has no owner?',
      'Which habit should change next week?',
    ],
  ],
];

export const policySections: [string, string[]][] = [
  [
    'Who this applies to',
    [
      'These rules apply to everyone who uses Workhuddle, including workspace owners, members and invited guests. They sit alongside the Terms of service.',
      'Workspace owners should make sure the people they invite know them.',
    ],
  ],
  [
    'Lawful use',
    [
      'Use Workhuddle only for lawful purposes. Follow the laws that apply to you, your organisation and the people whose information you record.',
      'Do not use it to plan or support fraud, intimidation or any other unlawful activity.',
    ],
  ],
  [
    'Respect for people',
    [
      'Do not harass, threaten, demean or discriminate against anyone in tasks, comments, names or files.',
      'Workload, time and activity information is for planning and support. Do not use it for covert or excessive monitoring, and tell people what is recorded about them.',
    ],
  ],
  [
    'Content you may store',
    [
      'Store only content you have the right to use. Do not upload material that infringes someone else’s rights or that is illegal to possess or share.',
      'Avoid passwords, payment card numbers, government identity numbers and health details in free text fields or attachments.',
    ],
  ],
  [
    'Security of the service',
    [
      'Do not try to reach accounts or workspaces that are not yours, get around permissions or limits, or interfere with other people’s use.',
      'Do not upload malicious software or send automated traffic that overloads the service. Do not scrape it.',
    ],
  ],
  [
    'Security testing',
    [
      'Testing needs care. Follow the reporting steps on the Security page, test only what you own and never access other people’s data.',
      'Report what you find privately and allow reasonable time for a fix.',
    ],
  ],
  [
    'Messages and invitations',
    [
      'Invite only people who expect to join. Do not use invitations, mentions or notifications to send advertising or unwanted messages.',
    ],
  ],
  [
    'If the rules are broken',
    [
      'We may remove content, limit features or suspend access for serious or repeated breaches, or where there is a risk to others or the law requires it.',
      'Where it is reasonable and safe, we explain what happened and give a chance to respond.',
    ],
  ],
  [
    'Reporting a concern',
    [
      'Tell us through the Contact page what you saw, where and when. If it concerns someone in your own workspace, your workspace owner may also be able to act quickly.',
    ],
  ],
];
