import { parse } from './details';
import type { solutions } from './routes';
import type { View } from '@/components/hero/preview';

const raw: Record<keyof typeof solutions, [View, string]> = {
  'software-development': [
    'Overview',
    `
Software teams juggle new features, bugs, reviews and releases at once. When each lives in a different tool, nobody can say with confidence what will ship.
Workhuddle keeps that work in one place, with a named owner and a visible stage for every item.
## Collect bugs and requests
Use issue templates so reports arrive with steps to reproduce, expected behaviour and severity.
> Bug: login loop | Request: dark mode
## Plan the sprint or release
Group work under a project and milestone, set priorities and agree who takes what.
> Milestone: version 2 | 14 issues
## Move work through review
Name your stages and add a review step, so unchecked changes do not count as done.
> In progress → Review → Done
## Look back and adjust
Read what finished, what slipped and what blocked you before planning again.
> 11 done | 3 carried over
~ The bug list and the plan are separate.|Both are visible together.
~ Release readiness is a guess.|Open items are listed.
? Does Workhuddle connect to our code host?|Do not assume an integration that is not listed in the app. You can link to pull requests in comments.
? Can we import existing issues?|Yes, by CSV, with a check before you confirm.`,
  ],
  startups: [
    'Overview',
    `
Early teams change direction quickly and everyone does several jobs. That is where promises get lost.
A light shared plan lets you move fast while still knowing who is doing what this week.
## Write down this week’s priorities
Pick a few outcomes and turn them into tasks with one owner each.
> Ship signup | Call 5 users | Fix billing bug
## Run the launch as a project
Put milestones and tasks together, so dates are realistic.
> Beta | Launch page | Public launch
## Surface blockers daily
Short written updates replace long status meetings.
> Blocked: waiting on domain
## Review and cut
Each week, close what is done and drop what no longer matters.
> 8 done | 2 dropped on purpose
~ Priorities live in the founder’s head.|The team can read them.
~ Everyone is busy on different things.|The week has shared goals.
? Is this too much process for three people?|Start with tasks and owners only. Add stages or fields when you miss them.
? What should we set up first?|One project for your next launch.`,
  ],
  marketing: [
    'Daily updates',
    `
A campaign passes through writers, designers and approvers, usually against a fixed date.
Workhuddle shows where each piece is, what it is waiting for and who acts next.
## Plan the campaign
Create a project with a milestone for each launch moment.
> Teaser | Announcement | Follow-up
## Brief each asset
Give every post, page or email a task with its owner, due date and definition of done.
> Launch email | Owner: Kabir
## Collect feedback in place
Comment on the task and attach the latest draft, so approvals are not lost in threads.
> Draft 3 attached | Approved
## Publish and review
Close each item when it is live, and note what to repeat next time.
> 9 published | 1 moved
~ Which draft is final?|The task holds it.
~ Approval is chased by message.|Review is a visible stage.
? Can clients or reviewers join?|Invite the people who need access and choose their role.
? Does it publish posts for us?|No. It plans and tracks the work; publish with your usual tools.`,
  ],
  'product-teams': [
    'Projects',
    `
Product teams weigh ideas, feedback and defects against limited time.
Linking priorities to real tasks shows whether the plan is actually being delivered.
## Capture feedback
Record requests and problems as issues and label where they came from.
> Label: customer | Label: sales
## Choose and group
Set priority and gather the chosen work into projects and milestones.
> Onboarding project | 3 milestones
## Follow delivery
Watch progress and blockers without interrupting engineers.
> 60% done | 1 blocker
## Review the release
Compare what was planned with what finished and carry lessons forward.
> Planned 20 | Done 17
~ The roadmap and tasks drift apart.|Projects are built from tasks.
~ Feedback is forgotten.|It has a record and a status.
? Is this a roadmap drawing tool?|It tracks projects, milestones and issues. Use it as the source of progress behind your roadmap.
? How do we handle ideas we will not do now?|Keep them labelled or close them with a reason.`,
  ],
  operations: [
    'Blockers',
    `
Operations work repeats: checks, renewals, requests and follow-ups. Missing one can be expensive.
Making routine work visible removes the dependence on memory.
## Schedule recurring work
Use recurring rules so routine tasks appear on time.
> Monthly access review | Weekly backup check
## Take requests consistently
Templates ask for the details once, up front.
> Equipment request | Vendor issue
## Assign and escalate
Give each item an owner and record blockers as soon as they appear.
> Waiting on vendor reply
## Keep the history
The activity log and task threads show what was done.
> Completed on time | Note attached
~ Someone usually remembers.|The task is created on schedule.
~ Requests arrive in any form.|They follow a template.
? Can we add our own fields?|Yes, custom fields capture details such as cost centre or vendor.
? Is this a compliance system?|No. It helps you track work; check your own audit requirements.`,
  ],
  'remote-teams': [
    'Daily updates',
    `
When people work in different places and hours, a question can wait a full day for an answer.
Written, shared context lets the next person continue without a meeting.
## Make ownership visible
Every task shows who holds it and where it stands.
> Asha: review | Ravi: build
## Post written updates
Say what moved, what is next and what is stuck.
> Done: draft | Next: review
## Hand over cleanly
Leave the decision and next step in the task before you sign off.
> Note for morning shift
## Respect time away
Record leave and holidays so dates account for them.
> Meera: leave | Public holiday
~ Wait for someone to wake up.|Read the task history.
~ Another status call.|A written update.
? Do we still need meetings?|Fewer status meetings. Keep time for decisions and people.
? How are notifications handled?|Each person sets preferences and can use digests.`,
  ],
  agencies: [
    'Workload',
    `
Agencies run many client jobs with the same people, so one delay ripples into others.
Separate projects with a shared view of workload keep delivery honest.
## One project per client job
Keep tasks, files and discussion for each client together.
> Client A: website | Client B: campaign
## Check capacity before promising
See open work and planned leave before agreeing a date.
> Designer: 6 open | Writer: 2 open
## Track time
Timers and timesheets show effort per piece of work.
> 3h design | 1h revisions
## Review delivery
Compare estimates with logged time and improve the next quote.
> Estimate 10h | Logged 13h
~ The loudest client wins.|Capacity is visible.
~ Hours are reconstructed on Friday.|They are logged with the work.
? Can Workhuddle send invoices?|No. Use logged time as an input to your billing tool.
? Should clients get access?|Only if you are comfortable with what their role can see. Check permissions first.`,
  ],
  'small-businesses': [
    'Overview',
    `
In a small business the plan often lives in a spreadsheet, a chat group and one person’s memory.
One shared list with owners and dates is usually enough to change that.
## Move your list in
Import a CSV or add the tasks you are working on now.
> 40 rows imported
## Give each task a name
Assign an owner and a date so nothing is “someone’s job”.
> Call supplier: Ravi, Friday
## Automate the regular jobs
Recurring tasks cover stock checks, payments reminders and similar routines.
> Every Monday: stock check
## Look once a week
Spend ten minutes on what is late or blocked.
> 2 late | 1 blocked
~ The spreadsheet is out of date.|The list updates as people work.
~ The owner remembers everything.|The team can see it.
? Do we need training?|Begin with adding, assigning and completing tasks.
? Can we take our data with us?|Yes, export tools are provided.`,
  ],
  enterprise: [
    'Reports',
    `
Across many departments, each team tends to report progress in its own way.
Shared structure with local flexibility makes work comparable without forcing one process on everyone.
## Organize people
Set up departments and teams that match how you work.
> Product | Operations | Marketing
## Agree common basics
Decide shared priorities, stages and required fields; let teams add their own.
> Shared stages | Team fields
## Control access
Use roles and permissions, and review them regularly.
> Admin | Member
## Review across teams
Use reports and exports for department reviews.
> 4 projects | 7 blockers
~ Every report looks different.|Teams share a structure.
~ Ownership is unclear between departments.|Each item names one person.
? Do you support single sign-on or a custom agreement?|Do not assume it. Contact us with your requirements before planning a rollout.
? How should we start?|Pilot with one or two teams, then expand what works.`,
  ],
};

export function solutionDetail(slug: keyof typeof solutions) {
  const [start, source] = raw[slug]!;
  return { start, ...parse(source) };
}
