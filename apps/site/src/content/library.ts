import { postMeta } from './post-meta';
/** "## " starts a section; every other line is a paragraph. */
const page = (title: string, intro: string, body: string) => ({
  title,
  intro,
  draft: false,
  sections: body
    .trim()
    .split('## ')
    .filter(Boolean)
    .map((block) => {
      const [heading, ...text] = block.trim().split('\n');
      return [heading!, text.join('\n')] as [string, string];
    }),
});

export const library = {
  about: page(
    'Everything your team needs to move forward.',
    'Why Workhuddle exists and the ideas that shape it.',
    `
## The problem we care about
Teams rarely fail for lack of effort. Work gets lost between chats, spreadsheets and memory, and nobody is sure who is doing what until a date has passed.
## What we are building
Workhuddle is one workspace for projects, tasks, workflows, blockers, workload and reports, so status comes from the work itself.
## Clear ownership
Every piece of work should have a name on it. Ownership tells people who to ask, who to help and who decides it is finished.
## Support, not surveillance
Visibility exists so that a team can notice overload and remove obstacles. It should never be used to watch people for its own sake.
## Honest communication
We describe what the product does, avoid invented numbers and say when something is not available yet.`,
  ),
  careers: page(
    'Work with us.',
    'How we think about hiring.',
    `
## Open roles
There are no open positions listed at the moment. This page will show roles when we are hiring.
## How we like to work
Write decisions down, give each piece of work an owner, raise blockers early and leave things clearer than you found them.
## What we look for
Care for the people using the product, clear writing, steady follow-through and willingness to say what you do not know.
## Introduce yourself
You are welcome to send a short note through the Contact page about what you do and what you would like to build. We cannot promise a reply about a role that does not exist.`,
  ),
  integrations: page(
    'Bring your work with you.',
    'How information moves into and out of Workhuddle today.',
    `
## CSV import
Import existing issues from a CSV file, including an export from Jira. Rows are checked before you confirm, so you can see problems first.
## Data export
Export issues or workspace data for your own analysis or archive. Export files are kept for 7 days.
## Email
Workhuddle sends invitations, account messages, notifications and digests by email. Each person controls notification preferences.
## Other tools
We do not list connections to other products until they are available. Tell us through the Contact page which one would matter most to your team.`,
  ),
  roadmap: page(
    'Where we are heading.',
    'How we decide what to work on. This page makes no delivery promises.',
    `
## Our priorities
We favour work that makes ownership clearer, status easier to trust and daily use faster.
## How ideas are judged
We ask who has the problem, how often it happens, what they do today and whether a simpler change would solve it.
## Why there are no dates
Plans change as we learn. We would rather announce something when you can use it.
## Shape what comes next
Send us the task you find awkward, what you expected and how often it happens. Concrete examples help most.`,
  ),
  help: page(
    'Help center',
    'Answers for getting started and solving common problems.',
    `
## Create your account
Choose Get started and enter your details. Verify your email from the message we send.
## Set up a workspace
Create a workspace for your company or team, then invite people and choose their roles.
## Add your first project
Create a project, add members, then create tasks with an owner and a date.
## Bring in existing work
Use CSV import. Review the rows that need attention before you confirm.
## Sign-in problems
Use the password reset link on the sign-in screen. If you use two-factor authentication, keep your recovery codes to hand.
## Missing notifications
Check your notification preferences and your email spam folder.
## Recover a deleted issue
Open Trash and restore it within 30 days.
## Still stuck
Use the Contact page. Say what you tried, what happened and what you expected, without including passwords.`,
  ),
  changelog: page(
    'Changelog',
    'Release notes for Workhuddle.',
    `
## Release history
No dated releases have been published yet. New entries will describe what changed, why and anything you need to do.
## Available in the app today
Projects and milestones, issues and workflows, blockers and daily updates, workload and time off, timesheets and reports, import and export.`,
  ),
  status: page(
    'Status',
    'Service availability.',
    `
## No live feed yet
This page does not currently monitor the service, so it cannot confirm whether everything is running.
## If something is not working
Check your connection, reload the page and try signing in again. Then contact us with the time it happened and what you saw.
## Security concerns
For a suspected security problem, follow the steps on the Security page.`,
  ),
};

const allPosts = {
  'jira-alternatives-for-small-teams': page(
    'Jira alternatives for small teams: how to choose',
    'What to compare before moving a small team off Jira, and when to stay.',
    `
## Start with the problem
Name what hurts today. Setup effort, unclear ownership and hard-to-read status are different problems with different fixes.
If Jira works and your team depends on sprints or integrations, switching may cost more than it saves.
## What to compare
Check how quickly a new person can find their tasks, whether stages match your process, how blockers appear and what you can export.
Common options include Linear for software teams, Asana for cross-team work management and Trello for simple boards. Workhuddle suits teams that want ownership, workload and leave in one place.
## A comparison you can run
Pick five real tasks, including one that is blocked and one that is overdue. In each tool, ask a teammate who has not seen it to find who owns each task and what is stopping it. Note where they need help. That tells you more than a feature list.
## Trial it safely
Import a copy of one project, run it for two weeks and ask the team what they stopped needing to ask. Keep the old tool until you decide.`,
  ),
  'how-to-choose-project-management-software': page(
    'How to choose project management software',
    'A practical checklist for picking a tool your team will keep using.',
    `
## List real workflows
Write down three things your team does every week. Test each candidate with those, not with a demo project.
## Check the basics
Can every task have one owner and a date? Can you see what is blocked? Can you see who is overloaded?
## Count the full cost
Include setup time, training, paid add-ons and the effort of leaving. Ask how you export your data.
## A worked example
A six person agency tests two tools with one client launch. It adds the same ten tasks to each, then asks three questions on Friday: what is late, what is blocked and who has room next week. The tool that answers without a meeting is the stronger candidate.
## Decide with the team
The people who update tasks daily should have a say. A tool nobody updates gives false reports.`,
  ),
  'kanban-vs-scrum': page(
    'Kanban vs Scrum: which suits your team?',
    'The difference between continuous flow and fixed sprints, in plain language.',
    `
## Kanban in short
Work moves across a board as capacity allows. You limit work in progress and pull the next item when one finishes.
## Scrum in short
The team plans a fixed period called a sprint, commits to a set of work and reviews it at the end.
## How to choose
Unplanned, steady requests usually suit Kanban. Work that benefits from a regular planning rhythm can suit Scrum.
Many teams mix them: a board with limits and a weekly review.
## An example of each
A support team takes requests every day. It limits work in progress to two items per person and pulls the next request when one closes.
A product team building a signup flow plans two weeks at a time, agrees the screens it will finish and reviews them together at the end.
## What to measure
With Kanban, watch how long an item takes from start to finish. With Scrum, compare what was committed with what was finished, and use the gap to plan the next sprint.
## Switching between them
Change one habit at a time. Keep your board, add a limit or a fixed planning day, and review after a month.`,
  ),
  'ownership-without-micromanaging': page(
    'Ownership without micromanaging',
    'How to give people clear responsibility and then let them work.',
    `
## What does task ownership mean?
Task ownership means one named person is answerable for the outcome. Others can help, but nobody has to guess who will follow it through.
## Agree the outcome
Describe the result and how it will be checked. Leave the method to the person doing it.
A useful test is whether a reviewer could say yes or no without asking what you meant. “Improve onboarding” fails it. “A new hire can set up their account from the checklist alone” passes.
## Choose check-in points
Agree when you will look, instead of asking whenever you feel unsure. Written updates make this calm.
For a two week task, a short note twice a week is often enough. Change the rhythm when the risk changes, and say why.
## Treat blockers as requests
When someone reports a blocker, respond with help. If raising one feels risky, people will stay quiet.
## Signs you are micromanaging
You ask for updates that are already written down, you change the method after work has started, or decisions wait for you even when the owner could make them.
## A short example
A lead asks Priya to own the new signup form. They agree it must work on a phone and send a welcome email, and that she will post an update on Wednesday.
Between those points the lead does not ask how it is going. Priya raises a blocker on Tuesday, gets help that day and keeps the decision about how to build it.
## When it goes wrong
If work is often late despite check-ins, look first at clarity and capacity. An owner with three competing priorities cannot be rescued by more status requests.
Fix the conditions, then look at the individual conversation.`,
  ),
  'a-weekly-review-that-works': page(
    'A weekly review that works',
    'A thirty minute routine that keeps plans honest.',
    `
## What is a weekly review?
A weekly review is a short, regular meeting where a team checks what finished, what slipped and what is blocked, then decides what happens next.
## Prepare in writing
Each person updates their tasks before the meeting, so no time goes on reporting.
## A thirty minute agenda
Five minutes: confirm what finished.
Fifteen minutes: discuss late, blocked and unowned work.
Ten minutes: agree next week’s priorities and owners.
## Look at exceptions
Discuss late, blocked and unowned work. Items on track need no discussion.
## Finish with decisions
Write who does what by when. Drop anything the team no longer intends to do.
## Keep the record short
One list of decisions is enough: what will happen, who will do it and by when. Long minutes are rarely read again.
Open next week with that list. It shows the team that decisions lead to action.
## If the review drags
Meetings grow when people solve problems inside them. Note the problem, name who will discuss it and move on.
If nothing is late or blocked, finish early.`,
  ),
  'seeing-overload-early': page(
    'Seeing overload early',
    'Signs that someone has too much, and what to do about it.',
    `
## What is workload management?
Workload management means comparing the work assigned to each person with the time they actually have, then adjusting before deadlines slip.
## Watch the signals
Many open tasks, repeatedly moved dates and late replies often appear before a missed deadline.
## Count the time people do not have
Leave, holidays, meetings and support duty all reduce capacity. Check them before assigning new work.
## Ask before moving work
Counts do not show difficulty. Ask what is taking the time.
## Change something
Move a task, move a date or cut scope. Noticing without acting only adds pressure.
## Make it safe to say
People often hide overload because it feels like failure. Ask regularly and respond with a change, not a pep talk.
A simple question works: what would you drop if you could?
## Prevent the next one
Look at where unplanned work comes from. Support requests, urgent fixes and reviews deserve planned time.
Leaving room for them makes every other date more believable.`,
  ),
  'how-to-write-a-task-brief': page(
    'How to write a clear task brief',
    'Five lines that stop a task coming back with questions.',
    `
## What is a task brief?
A task brief is a short description of the goal, the owner, the due date, what done means and what the task depends on.
## The five lines
Goal: why the work matters and what should change.
Owner: one person.
Due date: when it is needed, and what happens if it is late.
Done when: one or two checks a reviewer can verify.
Depends on: the people or work you are waiting for.
## An example
Goal: stop customers asking where their invoice is. Owner: Sana. Due: Friday. Done when: the invoice link appears in the confirmation email. Depends on: final wording from finance.
## Common mistakes
Describing the method instead of the result, naming a whole team as owner and leaving the due date blank.
## How long should it be?
Long enough that the owner can start without a meeting. For most tasks that is five or six lines.
If it needs pages, split the work or write a project plan first.
## Review it together
Ask the owner to say back what they will deliver. Differences show up in a minute instead of after a week.
Update the brief with what you agreed.`,
  ),
  'bug-triage-process': page(
    'A simple bug triage process',
    'How to sort incoming bugs so the important ones get fixed first.',
    `
## What is bug triage?
Bug triage is the routine of reviewing new reports, deciding how serious each one is and giving it an owner or closing it.
## Collect the same details every time
What happened, what was expected, steps to reproduce, device and browser, and severity.
## Separate severity from priority
Severity is how much harm the bug does. Priority is when you will fix it. A cosmetic fault on the sign-up page can be low severity and high priority.
## Decide in one pass
Each report is fixed now, scheduled, sent back for detail or closed with a reason.
## Keep the queue honest
Review old reports monthly. A long list nobody intends to fix hides the ones that matter.
## Who should triage
One person on rotation is usually enough. They do not have to fix anything, only make sure each report has an owner or a reason for closing.
Write down the rules so the next person decides the same way.
## Tell the reporter
Say what was decided, even if the answer is not now. People keep reporting problems when they can see reports are read.
A one line reply is enough.`,
  ),
};

/** Drafts are left out everywhere: pages, blog list, sitemap and feed. */
export const posts = Object.fromEntries(
  Object.entries(allPosts).filter(([slug]) => postMeta[slug]?.status !== 'draft'),
) as typeof allPosts;

export const templates: [string, string][] = [
  ['Meeting notes', 'Purpose:\nDecisions:\nActions and owners:\nOpen questions:'],
  ['Blocker report', 'What is stuck:\nImpact:\nWho can help:\nCheck again on:'],
  ['Handover', 'Done so far:\nStill to do:\nRisks:\nWhere the files are:'],
  [
    'Release checklist',
    'Scope confirmed:\nTested by:\nHelp pages updated:\nWho to tell:\nHow to undo:',
  ],
  ['Retrospective', 'What helped:\nWhat slowed us:\nOne change to try:\nOwner:'],
  ['Feature request', 'Who needs it:\nProblem:\nWhat they do today:\nHow often:'],
  ['Task brief', 'Goal:\nOwner:\nDue date:\nDone when:\nDepends on:'],
  ['Weekly review', 'Finished:\nSlipped, and why:\nBlocked:\nPriorities for next week:'],
  ['Bug report', 'What happened:\nExpected:\nSteps to reproduce:\nDevice and browser:\nSeverity:'],
  ['Project kickoff', 'Problem:\nOutcome:\nIn scope:\nOut of scope:\nMilestones:\nOwner:'],
  ['Daily update', 'Done:\nNext:\nBlocked by:'],
  ['Decision record', 'Question:\nOptions:\nDecision:\nReason:\nReview date:'],
];

export const questions: [string, string][] = [
  [
    'What is Workhuddle?',
    'A workspace to organize projects, coordinate teams and keep responsibilities clear.',
  ],
  ['Who is it for?', 'Teams that need to see who owns what and what is stuck.'],
  ['Can I manage several projects?', 'Yes. Each has its own tasks, members and milestones.'],
  ['Can I customize workflows?', 'Yes, with your own stages and allowed transitions.'],
  ['Does it support roles?', 'Yes. Roles and permissions control what members can do.'],
  ['Can I import existing tasks?', 'Yes, by CSV, including an export from Jira.'],
  ['Can I export my data?', 'Yes, the app includes data export.'],
  ['Is there two-factor authentication?', 'Yes, using an authenticator app with recovery codes.'],
  ['What does it cost?', 'There is a free plan and paid plans. See the pricing page.'],
  ['How long are deleted issues kept?', 'They stay in the trash for 30 days.'],
];
