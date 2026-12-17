# Decisions

Short records of choices that are not obvious from the code. Plan-level decisions are in `project.md` section 2.

## Phase 0 and 1

- **Prisma without its native engine.** `engineType = "client"` with the MariaDB driver adapter (works for MySQL). To go back to the standard engine, remove that line and the adapter in `src/lib/prisma.ts`.
- **Express 5**, so async route errors need no wrapper.
- **Email must be confirmed before sign-in.** A password reset also confirms the email.
- **Sessions are random tokens in a cookie, hashed in the database.** Revocable at once.

## Phase 2

- **Tenant ids in the URL are organization ids, not slugs.** The slug is for people and web URLs (`/w/<slug>`); the API stays unambiguous.
- **Strangers get 404, not 403.** Organization ids reveal nothing about who exists.
- **One owner, moved by transfer only.** No role change or invitation can grant owner. The owner cannot leave or be removed. This keeps "an organization always keeps one owner" true without a database constraint.
- **Admins cannot manage admins.** The plan says only the owner grants admin; we extend that to changing and removing admins and to their invitations.
- **No self role change.** Prevents lockouts and self-promotion.
- **Invitations are bound to an email address.** The signed-in account must own the address. A forwarded link is useless to anyone else. Sign-in already requires a confirmed email, so the address is proven.
- **One open invitation per address.** Inviting again replaces the old link. Expired invitations stay visible so they can be resent.
- **Invitation preview is public.** Possessing the token is the credential; it shows the workspace name, role and invited address only.
- **Emails hidden from people who cannot manage members**, including in search, so the search box cannot be used to find addresses.
- **Slug is generated and immutable for now.** Changing it would break links and bookmarks; a rename with redirects can come later.
- **Audit entries are written in the caller's transaction.** If the change rolls back, so does its log line.
- **Permission order differs slightly from the plan** in one place: for routes with a body, validation runs before the permission check, as the plan's request path says. Validation errors therefore reach people who would later get a 403; they reveal nothing beyond the schema.
- **Hand-written migration** (`20261213000000_organizations_and_permissions`), same reason as Phase 0. See `development.md`.

## Phase 3

- **Skills are a table**, not a column on the profile, so they can be searched and filtered with an index. This adds `employee_skills` to the plan's table list.
- **Roles and team roles are separate.** The workspace role says what you may do anywhere; the team role (`lead`, `member`) says who runs a team. Leading needs both. Only owner, admin and team lead roles may lead, and losing that role ends it immediately.
- **No second layer of permissions for team leads on creation.** Team leads cannot create or delete teams (the plan only gives them "own team"). Appointing leads is an owner and admin job, so a lead cannot hand their team to someone else.
- **Capacity is set by managers, not by the person.** The plan did not say. Letting people set their own would make the later workload warnings easy to game. Managers can view; changing it is for owners, admins and the team's lead. Revisit in Phase 9 when workload exists.
- **Capacity history, not a single number.** Rows with effective dates mean past utilization stays explainable after someone's hours change. An entry dated in the future is a scheduled change.
- **Departments are optional and flat.** No nesting. Deleting one keeps its teams and people. Capped at 100 so select boxes never need paging.
- **A "People" page was added** beside Teams. DESIGN.md's sidebar does not list it, but the plan's "people and teams" module needs somewhere to show profiles. It is a single nav constant to remove.
- **Reporting lines cannot loop.** Setting a manager walks up the chain first. The plan says nothing; a loop would break any future "everyone under this manager" query.
- **Viewers cannot edit even their own profile**, matching their read-only role.
- **Hand-written migration** (`20261214000000_teams_and_people`), same reason as Phase 0. Applied to a fresh MariaDB 10.11 database in the tests.

## Phase 4

- **Owner and manager are separate.** The plan lists both. The owner is accountable and the manager runs it day to day. Both are optional to fill in after creation (the creator owns it by default). A manager's "own" scope covers both roles.
- **Private means 404, not 403.** A forbidden answer would confirm the project exists. Roles that can never edit still get 403 on writes for every id, so nothing leaks.
- **Team membership grants visibility.** Assigning a team to a project makes its members part of the project, including for a private one, and the access follows the team as it changes.
- **Nobody can orphan a project.** Removing a person, or moving them to a role that cannot run projects, is refused while they own or manage a live project. The alternative (silently leaving it ownerless) breaks the plan's rule that all work has an owner.
- **No separate project roles.** Project members are just members. Review and approval duties arrive with issues and are per issue.
- **Archive instead of delete.** See `docs/database.md`.
- **Milestones, not issue progress, for now.** The overview's progress bar counts milestones. Issue counts join it in Phase 5. Tabs for Issues, Board, Timeline and Activity from the plan arrive with their features; this phase has Overview, Members and Settings.
- **Defaults.** New projects are public and active. Public suits most teams; choose private deliberately.
- **Hand-written migration** (`20261215000000_projects`), applied to a fresh MariaDB 10.11 database in the tests.

## Phase 5

- **Status is read-only for now.** New issues start in Backlog or To Do. Moving work between statuses, with allowed transitions and history, is Phase 6; building a bare status switch now would skip the history the plan requires. Statuses carry a `category` so reports survive a rename.
- **Workflows are rows already.** `workflows` and `issue_statuses` hold the default workflow, so the Phase 6 and 14 work needs no migration of existing issues.
- **Issues inherit project visibility.** One filter (`visibleIssues`) built on `visibleProjects`. Linked issues the viewer cannot see are dropped from the response rather than shown as locked.
- **Anyone who can create can edit.** The plan is silent on editing. Assignment, which carries accountability, keeps the plan's narrower scopes.
- **Managers' "project" scope** means projects they own, manage or belong to (directly or via a team). Team leads' "team" scope means people in a team they lead.
- **Assignee and reviewer must see the project.** Assigning someone to a private project they cannot open would hand them invisible work.
- **Subtasks are one level deep** and live in the parent's project. Deleting a parent deletes its subtasks.
- **Links.** `blocks`, `blocked_by` (the same row seen from the other end) and `relates`. A blocks-loop is refused. These links are informational in Phase 5: the "blocked" flag that stops an issue moving forward comes with blockers in Phase 8.
- **Soft delete, numbers never reused.** Matches the plan's conventions for issues.
- **Labels are workspace-wide**, unique ignoring case, created by owners, admins, managers and team leads.
- **Removing a person unassigns their issues** (database `SET NULL`); the activity log keeps who had them. Moving someone to Viewer leaves their existing assignments; revisit this in Phase 9 (workload).
- **Issue type and status are `ON DELETE RESTRICT`.** A used type or status cannot be deleted, so deleting a whole workspace must delete its issues first. The test reset does; Phase 11 data deletion must too.
- **Delete** is limited to owners, admins, the project's owner or manager, and the reporter.
- **Types and workflows have no endpoints yet.** They are rows so the Phase 14 builder needs no migration.
- **Hand-written migration** (`20261216000000_issues`) with a backfill for existing workspaces, applied to a fresh MariaDB 10.11 database in the tests.

## Phase 10: workload with holidays and leave

**What was built**

- Holiday calendars and holidays (`modules/holidays`): one workspace calendar and at most one per team, add, edit, remove, import, half-day holidays. Settings, Holidays screen.
- Time off (`modules/time-off`): request, approve or reject, withdraw or revoke. No balances, no accrual, no payroll. Time off screen with a "To review" list for approvers.
- `employee_capacity.working_days` (bit mask, default Monday to Friday), editable in the capacity card.
- The calculation, as pure functions in `packages/shared/src/workload.ts`.
- Workload API and screen (`modules/workload`, `features/workload`): per person and per team, week and month, with the issues behind every number, and reassign from the screen through the existing assign endpoint.
- Assign warning: `GET /workload/assign-check` and the `AssignCapacityHint` component, shown in the issue form and, as a confirm step, on the issue page.
- Permissions `holidays.manage`, `timeoff.request`, `timeoff.approve`, `workload.view`, in the shared list, its test table and `docs/permissions.md`.
- Migrations `20270201000000_holidays`, `20270202000000_time_off`, `20270203000000_capacity_working_days`.

**Key choices**

- **Calendars combine per member through `listHolidaysForMember`.** A person's holidays are the workspace calendar plus the calendar of every team they belong to. Later work that needs "which holidays apply to this person" must call it (`modules/holidays/holidays.repository.ts`) and not rebuild the rule. A date that comes from more than one calendar counts once and the larger portion wins (a full day beats a half day); portions are never added. A holiday that falls inside approved leave also counts once. Holidays and leave on days the person does not work are ignored.
- **Available hours** = weekly hours spread over the working days, minus holidays, minus approved leave. Only `approved` leave counts. The capacity entry in force on each day is used, so a change in the middle of a period is exact.
- **Utilization** = remaining estimated hours due in the period / available hours x 100. Below 70 under capacity, 70 to 90 balanced, above 90 to 100 near capacity, above 100 over capacity. The comparison uses whole hundredths of an hour so 70, 90 and 100 land exactly where the plan puts them.
- **"On leave"** when capacity exists but no hours are left. **"No capacity set"** when no capacity entry has started in the period; it is not leave, and the person is left out of team totals (counted in `withoutCapacity`).
- **Remaining work** is open (not Done) issues due in the period with an estimate above zero, and only issues with no open children. A child that is Done, in the trash or merged away is not open. An issue with open children carries no hours itself, its children do, so a parent and its children never count twice; such parents are listed apart as "Counted through their subtasks". An issue with no estimate, or an estimate of zero, is listed as unestimated and never counted as zero. Open issues with no due date belong to no period; they are listed apart.
- **Overdue work** is open work, with no open children, that was due before the period started. Each person gets a separate "Overdue (not in this period)" list showing every such issue with its estimate, or "No estimate". It is never counted as zero, never hidden, and never added to utilization. It is relative to the period shown, so for next week it also holds issues due this week that are still open.
- **Periods** are Monday to Sunday weeks and calendar months. "Today" is the date in the organization's time zone (`currentAnchor`), so a Sunday evening in UTC can already be Monday for the workspace.
- **Who sees what.** Owner and admin everyone; manager the people in projects they own, manage or belong to (including through teams); team lead their team; employee themselves; viewers none. Team totals only for people who see every member of the team (owner, admin, team lead). People are listed alphabetically and never ranked.
- **Private projects.** Issues are read with `visibleIssues` for the person looking, so a manager or team lead who cannot open a private project never sees its issues, keys or titles, and their view of someone's numbers can understate it. `partialView` tells the screen to say so; it is a fixed statement for non-admin roles, so it reveals nothing about hidden work.
- **Leave approval.** Owner and admin for anyone, themselves included; a team lead for people in teams they lead; a person's reporting manager whatever their role. Nobody else decides their own request. A person outside the approver's reach gets 404, not 403. A person may withdraw their own entry in any status; an approver may revoke one they could decide. Both are logged as `time_off.cancelled`. Two pending or approved entries cannot share a day.
- **Assign warning.** `assign-check` projects the new assignee's week (the week of the due date, or this week with none). It adds the issue's hours only when it has an estimate and is due in that week, and says why when it does not. It warns at near or over capacity and never blocks. A caller who may not see the assignee's workload gets the band only. The existing assign flow got one small edit: it records the projected band in the activity entry, best effort, and never fails because of it.
- **Time zones for dates.** Holidays, leave and due dates are plain calendar dates with no time zone.

**Functions later work must reuse**

- `computeWorkload`, `combineWorkloads`, `projectAssignment`, `utilizationLabel`, `periodFor`, `shiftAnchor`, `currentAnchor` (`packages/shared/src/workload.ts`).
- `workingDaysToMask`, `maskToWorkingDays` (`packages/shared/src/working-days.ts`).
- `listHolidaysForMember` (holidays repository) and `listApprovedForMembers` (time-off repository) for the inputs.
- `checkAssignCapacity` and `capacityNote` (`modules/workload/workload.service.ts`); `AssignCapacityHint` on the web.
- `approvalScope` (`modules/time-off/time-off.service.ts`) for "whose leave may this person decide".

**Known gaps**

- A parent's hours are dropped while it has open children, even when the children are unestimated or assigned to nobody, so that work shows only in the children's lists. Estimate the children (or the parent's remaining work) to make it count.
- A half-day holiday and a half-day leave on the same date count as one half, not a full day.
- There is no "request on behalf of someone else" and no notification when leave is requested or decided; Phase 8 notifications should add both. A rejection note is saved and shown to the person on the Time off screen; an approval note can be sent through the API but the screen does not ask for one.
- The workload screen reads every visible person in one request; for a very large workspace it needs paging.
- Holidays are loaded per person (`listHolidaysForMember` once each). Fine for tens of people; batch it if workspaces grow.
- The band `assign-check` shows to someone who may not see a person's hours still hints at load; hide it too if that matters.
- Bulk assign (Phase 6/7 code) is untouched and does not warn.

**Commands to run**

```
pnpm install
pnpm --filter api exec prisma generate
pnpm db:deploy
pnpm -r typecheck
pnpm lint
pnpm --filter @work/shared test
pnpm --filter api test -- holidays time-off workload people
pnpm --filter api test
```

`prisma migrate dev` may offer a small follow-up migration because the SQL is hand-written, as `docs/development.md` describes; accept it. Run the full API suite once, because Phase 10 touched `people`, `issues` (assign) and `organizations` (routes).

If `pnpm db:migrate` reports drift and lists migrations that are in the database but not in this branch (for example `20270101000000_collaboration_comments` from the Phase 8 branch), the development database was shared with another branch. Do not reset it just for that: point `.env` at a database of its own for this branch and run `pnpm db:deploy`, or use `pnpm db:deploy` on the shared one. Phase 10's migrations (`202702xx`) sort after those and apply cleanly either way. The tests use their own database and are not affected.

## Web

- **One shell, many pages.** `(app)/layout.tsx` gates on the session; `AppShell` renders navigation once.
- **Workspace routes live under `/w/<slug>`** so they never collide with `/login`, `/profile` and friends.
- **Native `<select>`** for roles, time zones and filters: accessible everywhere and keyboard friendly, styled to match inputs.
- **Not-yet-built navigation is shown greyed out**, not hidden, so the target structure from DESIGN.md is visible while building. One constant turns it off.
