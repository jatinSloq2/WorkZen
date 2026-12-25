/** "## " starts a chapter, "- " is a checklist item, other lines are paragraphs. */
const source = `
## Turn goals into tasks
A goal such as “improve onboarding” gives nobody a place to start. Break it into results you could show someone: a shorter signup form, a welcome email, a first project created for new accounts.
Each result becomes one or more tasks. A good task can be finished by one person in a few days. If it cannot, it is probably a project or a milestone.
Start with the first week or two in detail and leave later work rough. Plans made far ahead change, and detailed tasks that go stale cost more than they help.
Before you begin, write what is out of scope. It is the cheapest way to stop a small piece of work growing without anyone deciding it should.
- Every goal has a visible result
- No task is larger than a few days
- Out of scope is written down
## Give every task one owner
Shared ownership often means nobody follows up. Name one person who answers for the outcome, even when several people contribute.
Owning a task is not doing all of it. The owner keeps the status honest, asks for help and confirms that it is finished.
If nobody can take a task, treat that as information. The team has more work than room, a skill is missing or the task is unclear. Decide which before assigning it to someone who is already full.
When ownership changes, write a short handover in the task: what is done, what remains and what to watch for.
- Each open task names one person
- Unowned work is reviewed weekly
- Handovers are written on the task
## Write what done means
“Done” means different things to the person building and the person waiting. Agree a few checks before work starts.
Good checks can be verified by someone else. “The link opens the correct page on a phone” works. “The page is good” does not.
Include the dull parts that usually get forgotten, such as updating a help article, telling the people affected or removing an old version.
If the checks change halfway, edit the task and say why, so the new target is visible to everyone.
- Checks can be verified by another person
- Follow-up work is included
- Changes are recorded on the task
## Set priorities people can use
If everything is high priority, nothing is. Keep the top level for work that would cause real harm if it waited.
Order matters more than labels. A short ordered list tells people what to pick up next without asking.
When something urgent arrives, say what it replaces. Adding work without removing any only moves the delay somewhere you cannot see.
Revisit priorities on a fixed day. Changing them hourly costs more than working in a slightly imperfect order.
- The next three items are clear
- Urgent work names what it displaces
- Priorities are reviewed on a set day
## Limit work in progress
Starting is easy and finishing is where value appears. Ten half-done items deliver nothing, while five finished ones do.
Try a simple limit, such as two active tasks per person. It is a prompt to talk, not a rule to enforce blindly.
When you reach the limit, finish something, unblock a colleague or review waiting work before starting anything new.
Watch the review stage. Work often piles up there because reviewing feels less urgent than creating.
- Each person has few active tasks
- Reviews are picked up within a day
- Finishing comes before starting
## Raise blockers early
A blocker raised on Monday is a small request. The same blocker on Friday is a missed date.
Write what is stuck, what would free it, who can help and when you will check again. That turns a complaint into an action.
Leads set the tone. Thank people for raising problems and help first, ask how it happened later.
Look for repeats. If the same approval blocks work every week, change the process instead of chasing it again.
- Blockers name who can help
- Each has a date to check again
- Repeated causes get fixed
## Plan around real capacity
A full working week is not a week of task time. Meetings, support and interruptions take their share.
Check leave, holidays and open work before promising a date. Ask the person doing the work how long it might take.
Keep some room free. A plan with no slack fails at the first surprise.
When the plan does not fit, choose openly: move the date, reduce the scope or move work to someone with room.
- Leave and holidays are checked
- Some time is left unplanned
- Overload leads to a clear choice
## Run a weekly review
Thirty minutes is enough for most teams. Ask people to update tasks beforehand, so the meeting is not used for reporting.
Look at what finished, what slipped, what is blocked and what has no owner. Skip anything that is on track.
Ask why work slipped without looking for someone to blame. Unclear tasks and surprise work are common causes.
End with a short list of decisions, each with a name and a date. Check that list first next week.
- Tasks are updated before the meeting
- Only exceptions are discussed
- Decisions have names and dates
`;

export const chapters = source
  .trim()
  .split('## ')
  .filter(Boolean)
  .map((block) => {
    const [title, ...lines] = block.trim().split('\n');
    return {
      title: title!,
      text: lines.filter((l) => !l.startsWith('- ')),
      checks: lines.filter((l) => l.startsWith('- ')).map((l) => l.slice(2)),
    };
  });
