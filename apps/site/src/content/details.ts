/** Lines: plain = overview, "## " chapter, "> " screen rows, "~ " before|after, "? " question|answer. */
const raw: Record<string, string> = {
  'project-management': `
A project is the home for one piece of work that has a goal, such as a release, a campaign or a client job. It holds the tasks, the people, the teams and the milestones together, so anyone joining can understand it without asking for a tour.
Use it to answer three questions quickly: what are we delivering, how far along are we and what could stop us.
## Set up the project
Name it after the outcome, not the department. Add the members and teams who will do the work, so ownership and access are clear from the first day.
> Website launch | Team: Product, Engineering | 4 members
## Break it into milestones
Choose a few checkpoints a person outside the team would recognise, such as designs approved or beta ready. Give each a date and attach the tasks that lead to it.
> Designs approved ✓ | Build complete | Launch
## Start from a template
When work repeats, a project template brings its milestones, custom fields and issue templates, so nobody rebuilds the plan from memory.
> Client onboarding template | 3 milestones | 2 issue templates
## Run it week by week
Look at unfinished milestones, open blockers and overloaded people. The activity log shows what changed since you last looked.
> 1 milestone due | 2 blockers | 6 tasks finished
~ The plan is in a slide nobody updates.|The plan is the same place the work happens.
~ Status is gathered by asking around.|Status is visible from the tasks.
? How big should a project be?|Big enough to have its own goal, small enough that one person can explain its state. Split it if milestones have nothing to do with each other.
? Can several teams share a project?|Yes. Projects can have both individual members and teams.`,
  'task-management': `
Tasks are where plans turn into actions. Each one records what needs doing, who answers for it, how urgent it is and where it stands.
A well written task saves a meeting: the owner knows what to do and a reviewer knows how to check it.
## Write a clear task
Start the title with a verb. In the description, say why it matters and what done looks like. Attach the file or screenshot someone would otherwise ask for.
> Fix invite email link | Owner: Ravi | Priority: High
## Organize with fields and links
Labels group similar work. Custom fields capture what is special to your team. Relationships show that one task blocks, duplicates or relates to another.
> Label: email | Customer: internal | Blocks: launch email
## Automate the routine
Recurring rules create repeating work on schedule. Issue templates prefill the structure, so reports arrive complete.
> Every Monday: review queue | Monthly: access check
## Work from your own list
My issues gathers what is assigned to you. Search and filters answer narrower questions, such as what is high priority and still open.
> 3 open | 1 high priority | 1 due today
~ A request is mentioned in chat and forgotten.|It becomes a task with an owner.
~ Two people do the same thing.|The assignee is visible to everyone.
? Can a task have more than one helper?|Others can comment and contribute, but name one person to answer for the result.
? What happens to deleted tasks?|They stay in the trash for 30 days and can be recovered before permanent deletion.`,
  'team-collaboration': `
Collaboration works best when the discussion and the work are in one place. Comments, mentions, files and updates stay attached to the task they are about.
Months later, someone can read the thread and see not only what was decided but why.
## Discuss on the task
Ask questions in comments instead of private messages. State the decision in a final comment so readers do not have to reconstruct it.
> Meera: Shorter headline? | Kabir: Agreed, updated
## Bring in the right people
Mention a teammate when you need them. React to acknowledge without adding another notification-worthy reply.
> @Asha can you check the copy? | 👍 2
## Keep files beside the work
Attach designs, logs and documents to the task, so nobody has to hunt through inboxes for the latest version.
> layout-v3.png | error-log.txt
## Choose what reaches you
Subscribe to work you care about and set notification preferences. Digests gather updates for people who prefer fewer interruptions.
> Mentions: on | Daily digest: on
~ Decisions are buried in message threads.|The reason sits on the task.
~ Handovers need a long call.|The new owner reads the history.
? How do we avoid noisy threads?|One topic per task. Create a linked task when a side discussion turns into separate work.
? Can people stop notifications?|They can adjust preferences; essential account messages may still be sent.`,
  'workflow-management': `
A workflow is the path work takes from idea to finished. Workhuddle lets you name the stages and control the moves between them, so the board reflects how your team really works.
Start simple. Add a stage only when it changes who acts next.
## Name the stages
Use words everyone understands. A common start is to do, in progress, review and done.
> To do | In progress | Review | Done
## Control the moves
Transitions define which changes are allowed, for example preventing work from jumping straight from to do to done.
> In progress → Review ✓ | To do → Done ✕
## Check before closing
Send work for review and record the result. Sending it back with a reason is faster than discovering the problem later.
> Review requested | Changes needed | Approved
## Improve from history
Status changes are recorded. Look for stages where work waits longest and ask what would unblock them.
> 2 days in progress | 4 days waiting for review
~ Everyone has a private idea of “almost done”.|Each stage has one meaning.
~ Unchecked work ships.|Review is a visible step.
? How many stages should we have?|Usually four to six. More stages often mean more updating and less clarity.
? Can we change it later?|Adjust it as you learn, and tell the team what changed and why.`,
  'team-workload': `
Workload shows how open work is spread across people, so leads can act before someone is overwhelmed or left waiting.
Numbers are a prompt for conversation. Two tasks can differ enormously in size, so ask before moving things.
## See who carries what
Compare open work by person and notice long lists, close deadlines and empty queues.
> Asha: 3 open | Ravi: 7 open | Meera: 2 open
## Add capacity and skills
Record working capacity and skills, so suggestions about who can help are realistic.
> Meera: part time | Skills: design
## Respect time away
Time off and holiday calendars show unavailable days before you promise a date.
> Kabir: leave Friday | 25 Dec: holiday
## Rebalance together
Reassign with a note explaining the context, and check the dates that depend on the moved task.
> Move 2 tasks: Ravi → Meera
~ Overload is discovered when a deadline slips.|It shows while there is time to act.
~ Work goes to whoever answers first.|It goes to someone with room and the skill.
? Is this employee monitoring?|It is meant for planning and support, not ranking people. Tell your team what is recorded and why.
? How often should we check?|A short weekly look suits most teams, plus whenever plans change.`,
  accountability: `
Accountability means everyone can see what they have committed to, and problems are raised early without blame.
Workhuddle connects ownership, due dates, blockers and daily updates, which replaces much of the chasing.
## Give every outcome an owner
One name per task. The owner can ask for help, but stays the person who reports on it.
> Release notes: Asha | Due Friday
## Raise blockers early
Record what is stuck and what would free it. A visible blocker is a request for help, not a failure.
> Waiting on server access | Needs: admin
## Share short updates
Daily updates linked to issues say what moved, what is next and what is in the way.
> Done: layouts | Next: build | Blocked: none
## Record time where useful
Timers, work logs and timesheets show where effort went, which helps the next estimate.
> 2h 30m logged | Timesheet: this week
~ Problems surface after the deadline.|Blockers are listed while open.
~ Stand-ups repeat the task list.|Updates are written; meetings solve problems.
? What if a date cannot be met?|Say so as soon as you know, record why and agree a new date.
? Do we need time tracking?|Only if it answers a real question, such as billing or estimating.`,
  analytics: `
Reports turn everyday task changes into a view of delivery. They help you ask better questions, not judge individuals from a single number.
Good reporting depends on up-to-date tasks, so agree simple habits first.
## Look at completion
Compare finished and open work for a project or team, then read the open items behind the number.
> 24 done | 11 open | 2 blocked
## Find uneven load
The workload view shows where work is concentrated and likely to queue.
> Ravi 7 | Asha 3 | Meera 2
## Learn from time records
Compare logged time with estimates and adjust how you plan similar work.
> Estimate 4h | Logged 6h
## Export for deeper analysis
Export issues or workspace data when you need your own charts or an archive.
> Export ready | Download link: 24 hours
~ A status report takes an afternoon.|Current numbers come from the tasks.
~ Planning is based on memory.|It is based on recorded work.
? Which number matters most?|Start with what is blocked and overdue, because you can act on it today.
? Why do reports look wrong?|Usually tasks were not updated. Make updating status part of finishing work.`,
  'issue-tracking': `
Issue tracking gives every bug, request and operational problem a record, an owner and an ending.
Reporters can see that something happened, and the team can see patterns instead of isolated complaints.
## Capture it completely
Describe what happened, what was expected and how to reproduce it. A template asks for this every time.
> Bug: invite link fails | Steps attached
## Triage regularly
Set type, priority and owner. Link duplicates so effort is not split.
> Priority: High | Duplicate of an earlier report
## Fix and verify
Move it through your workflow and have someone confirm the fix before closing.
> In progress → Review → Done
## Bring history with you
Import existing items by CSV and check the reported problems before confirming the import.
> 120 rows checked | 3 need attention
~ Reports vanish into an inbox.|Each has a visible status.
~ The same bug is fixed twice.|Duplicates are linked.
? Who should triage?|Rotate one person, so new reports are always read.
? Can we recover a deleted issue?|Yes, from the trash within 30 days.`,
};

export const detail = (slug: string) => parse(raw[slug]!);

export function parse(source: string) {
  const lines = source.trim().split('\n');
  const chapters: { title: string; text: string; rows: string[] }[] = [];
  const intro: string[] = [];
  const pairs = (mark: string) =>
    lines.filter((l) => l.startsWith(mark)).map((l) => l.slice(2).split('|') as [string, string]);
  for (const l of lines) {
    if (l.startsWith('## ')) chapters.push({ title: l.slice(3), text: '', rows: [] });
    else if (l.startsWith('> ')) chapters.at(-1)!.rows = l.slice(2).split(' | ');
    else if (l.startsWith('~ ') || l.startsWith('? ')) continue;
    else if (chapters.length) chapters.at(-1)!.text += l;
    else intro.push(l);
  }
  return { intro, chapters, shifts: pairs('~ '), faq: pairs('? ') };
}
