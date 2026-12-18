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

## Phase 7

- **Rules are rows, switches are columns.** Allowed moves live in `workflow_transitions`; a project's review and testing switches are columns on the project. The effective moves are worked out by one pure function in the shared package, used by the server and the board.
- **A skipped stage is bridged, not deleted.** With review off, In Progress goes to Testing. Issues already sitting in a skipped stage can still leave it.
- **Approval, not a flag.** With review required, Done needs an approval newer than the last return to In Progress, so rework needs a new review.
- **Blocked means a Phase 9 blocker.** A "blocked by" link is information only. `hasOpenBlocker` is the one place to change.
- **Outbox instead of queueing inside the transaction.** Redis cannot join a database transaction. The row commits with the change; the queue is told afterwards; a sweep covers a missed hand-off.
- **One workflow per workspace for now.** The builder arrives in Phase 19. Moving or cloning issues between projects relies on that.

- **Review and testing default to ON for new projects (flipped in Phase 9).** Phase 7 had them off because Done would be unreachable without a way to approve; Phase 9 adds that, and migration `20270402000000_stages_default_on` changes only the column defaults. Existing projects were NOT changed: they keep their current values (off, from `20261220000100_stages_default_off`) and owners/admins/managers can switch them on in project settings.
- **The board is a view, the server is the rule.** Any drop is accepted by the screen; the server refuses invalid moves and the card returns. Drag and drop is native HTML5 (no library); the Move menu and keyboard cover touch and screen readers.
- **Swimlanes group, they do not assign.** Dropping a card in another lane only changes its status.
- **Quick create only in Backlog and To Do**, the only statuses an issue can start in.
- **The palette is outside the workspace provider**, so shared actions (create dialog, help, open issue) live in a context above it.
- **Every hand-written migration declares `DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci` on each `CREATE TABLE`**, temporary tables included. Without it MySQL uses its own default (`utf8mb4_0900_ai_ci`) and any join or comparison with an existing table fails with error 1267. Copy the closing line from a Prisma-generated migration.

## Phase 8A (collaboration)

Part A of Phase 8: rich text, comments, mentions, reactions, the issue timeline, attachments and following. Notifications, email and digests are part B and wait for Phase 7 to merge.

### What was built, and the key choices

- **Where the "Phase 6" decisions are.** This file has no Phase 6 section, so Phase 6 was read from the code: `issues.service` (`loadVisible`, `accessTo`, `seesProject`, `runsProject`), `issues.transfer.service` (merge) and the 20261217 to 20261219 migrations.
- **Rich text is a sanitized JSON document** (`packages/shared/src/rich-text.ts`). One whitelist of nodes (paragraph, heading 1 to 3, bullet and ordered lists, code block, blockquote, hard break, mention, image), marks (bold, italic, strike, code, link) and attributes. Unknown nodes are unwrapped, unknown marks and attributes dropped, links keep only http, https and mailto. The same function runs on save (inside the Zod schema `richBodySchema`, so no route can skip it) and again when a stored document is read, and the web app runs it before rendering. Nothing produces HTML: the web app builds React elements, so text is always text.
- **Images are attachments only.** An image node carries an `attachmentId`, never a URL. Until attachments exist (part 5) `prepareBody` passes an empty allowed set, so images are removed on save.
- **Mentions.** The editor inserts a mention node with a member id. The server keeps a mention only for a member of this workspace who can see the project (`visibleMentions`, using `seesProject`); any other becomes plain `@name` text, with no error. At most 20 per comment. Rows go in `mentions` and the person follows the issue (`mentioned`). Deleting a comment removes its mention rows. Nothing is sent: that is part B.
- **Edit history stores the text an edit replaced** (`comment_edits`). Version 1 is the first snapshot, the last version is the live comment. Edits are guarded by `edit_count` (compare and set), so two edits at once cannot lose a snapshot. Saving identical text is not an edit. At most 100 edits per comment.
- **Only the author edits.** An admin who disagrees deletes, in the open. Deleting is for the author, owners, admins and the project's owner or manager (`comments.moderate`, scope `own` for managers).
- **Soft delete keeps the row and hides the words.** A deleted top-level comment stays in the list as a tombstone only while a live reply hangs under it. A deleted comment cannot be edited, replied to or opened in history.
- **One level of threading**, enforced twice: the service refuses a reply to a reply, and the composite key `(organization_id, issue_id, parent_id)` guarantees a reply belongs to the same issue as its parent. At most 200 live replies per comment.
- **Read-only issues stay read-only.** Writing is refused on an archived project and on a merged issue, like every other edit.
- **Comments are not cloned. Merge copies them** (new rows on the target, same authors and dates, `copied_from_key` records the source key; history, mentions and reactions stay with the original). Move needs no copy: comments follow the issue.
- **Subscriptions.** Commenting subscribes the author (`commenter`); a mention subscribes the person (`mentioned`). Existing rows are kept. Assignee, reporter and reviewer follow implicitly; part B must add them when it sends.
- **`issue_status_history` will be added to the timeline after Phase 7 merges.** Until then status changes come from the `issue.transitioned` rows in `activity_logs`.
- **Audit.** `comment.created`, `comment.edited` and `comment.deleted` are written in the same transaction. The issue timeline (part 4) shows comments from `comments` itself, so it leaves `comment.*` entries out to avoid showing each twice.
- **Reactions compare emoji in a binary collation** (`20270103000000_reactions_emoji_binary`). Under `utf8mb4_unicode_ci` most emoji weigh the same, so two different reactions collided on the unique key. Any future column that is unique by emoji needs `utf8mb4_bin` too.
- **Reactions use a fixed set of eight emoji** (`REACTION_EMOJIS`). The table has a `target_id` (the comment id, or the issue id) because a unique key over a nullable `comment_id` would allow a person to react twice to the issue.
- **The decisions file lives at `docs/decisions.md`** (not DECISIONS.md at the root).
- **Mounted in `organizations.routes.ts`**, not `issues.routes.ts`, to stay clear of the Phase 7 agent's edits: `/organizations/:orgId/issues/:issueRef/comments`.
- **Hand-written migration** (`20270101000000_collaboration_comments`): comments, comment_edits, mentions, reactions, issue_subscriptions. Attachments get their own migration in part 5. All 8A migrations use the 202701xx range.

**Editor and screens (web)**

- **TipTap v2** (`@tiptap/react`, starter kit, link, mention, placeholder). `rich-text-editor.tsx` has a toolbar (bold, italic, strike, code, link, headings 1 to 3, lists, code block, quote, image), Ctrl or Cmd + Enter to send, Escape to cancel, and an `@` list that offers only people the server will accept. The toolbar and the mention list are keyboard operable and labelled.
- **Images are attachments.** A pasted, dropped or chosen image is uploaded as an attachment of the issue, and the document holds only its id. It loads from `/attachments/:id/content`, which checks permission and redirects to a short-lived signed link. A picture pasted into a comment you never send stays listed under Files.
- **`rich-text-view.tsx` builds React elements, never HTML**, and runs the shared sanitizer first. Content headings render as h3 to h5.
- **The Discussion panel** (`discussion-panel.tsx`) is mounted in `issue-screen.tsx` with one line after `LinksPanel`. Tabs: Comments (threads, reply, edit, delete, history dialog, reactions), Activity (timeline), Files. Header: Follow button. Each list has loading, empty and error states and a retry.
- **The composer clears only after the server accepts**, so a failed send keeps what was typed.

**Reactions, following, mentions picker**

- `PUT/DELETE /issues/:ref/reactions/:emoji` and `.../comments/:id/reactions/:emoji`. Adding twice is fine. One per person per emoji per target, enforced by `reactions.target_id`.
- `GET/PUT/DELETE /issues/:ref/subscription`. Viewers may follow what they read. The assignee, reporter and reviewer show as following (`implicit`) without a row.
- `GET /issues/:ref/comments/mentionable?q=` lists up to 8 people who can see the project, for people who can comment.

**Timeline** (`GET /issues/:ref/timeline?kinds=&order=&page=`)

- A merge of **sources** (`SOURCES` in `timeline.service.ts`): comments, and `activity_logs` rows for the issue (status, field, assignment, links, clone, move, merge, restore, attachments). Each source returns its newest `skip + take` rows and its total, so pages are exact. Comments are flat entries (replies carry `parentId`); threading is in the Comments tab.
- **Adding `issue_status_history` after Phase 7 merges:** add one more `TimelineSource` with `kinds: ['status']`, and drop `issue.transitioned` from `ACTIONS` so status changes are not listed twice (or keep both and de-duplicate by transition id).
- A merge is shown on the surviving issue too, by matching `metadata.into.key`.
- `issue.updated` rows only store the names of the changed fields, so the timeline says "changed the title, due date" without old and new values.

**Attachments**

- **Table** `attachments` (migration `20270102000000_collaboration_attachments`): organization_id, issue_id (composite key), uploaded_by_id, filename, content_type, size, `storage_key`, `copied_from_id`, soft delete.
- **Upload** is the raw file as the body: `POST /issues/:ref/attachments?filename=` with `Content-Type`. No multipart library. The permission check runs before the body is read.
- **Type and size checks, three ways:** declared type in an allow-list (png, jpeg, gif, webp, pdf, txt, csv, zip, docx, xlsx, pptx), extension fits the type, and the first bytes fit (`file-types.ts`). SVG, HTML and scripts are not allowed. Text must have no NUL byte and must not open like markup. 10 MB, 50 files per issue.
- **Storage** is `lib/storage.ts` (S3 SDK, private bucket, signed GET links valid 5 minutes, forced content type and disposition). Without `S3_BUCKET` uploads answer 503. Keys are `orgs/<org>/issues/<issue>/<uuid>` and hold no user input. Tests use `tests/fake-storage.ts` through `setup.ts`.
- **Merge** copies live attachments (new id, same `storage_key`) and rewrites image ids inside copied comments. Clone copies nothing. Move needs no copy.
- **Delete is soft and never removes the object**, because a merge can share one object between two rows. See known gaps.

**Tables and functions later work must reuse**

- Tables: `comments`, `comment_edits`, `mentions`, `reactions`, `issue_subscriptions`, `attachments`.
- Shared (`packages/shared`): `sanitizeRichText`, `keepRefs`, `plainText`, `safeHref`, `richBodySchema`, `REACTION_EMOJIS`, `ATTACHMENT_TYPES`, the DTO types, permissions `comments.create`, `comments.moderate`, `reactions.create`, `attachments.upload`, `attachments.moderate`.
- API: `comments.service.toDto`, `readDoc`, `loadIssueForWrite`; `reactions.repository.forTargets` and `summarize`; `attachments.repository.liveImageIds` and `copyToIssue`; `comments.repository.copyToIssue`; `lib/storage.getStorage`.
- **For part B (notifications):** the recipients of a comment are `issue_subscriptions` plus the issue's assignee, reporter and reviewer, minus the author, minus anyone who can no longer see the project. `mentions.created_at` marks when someone was named; on an edit only newly added rows are new (rows are replaced in place, so compare against `created_at`). Queue through `outbox_events` from Phase 7. Nothing in 8A sends anything.

**Known gaps**

- Stored objects are never deleted (soft delete, shared keys). A sweep job should delete an object when no row, deleted or not, points at its key. Do it with the Phase 14 hardening work.
- A comment's `body_text` has no full-text index. Phase 11 adds it with search.
- Upload is not rate limited beyond the global limiter.
- The request body limit is 100 kb for JSON, so a comment near the 100,000-character cap with many multi-byte characters can be refused with 413 before the editor limit.
- Issue descriptions are still plain text, not the rich editor.
- Reactions use a fixed set of 8 emoji.
- A viewer's write to a private project's issue is refused with 403 (role), not 404, because role is checked before the issue is looked up. The answer is the same for any id, so it does not reveal the issue.
- Edit history is open to anyone who can see the issue (a choice, so edits are accountable).
- No live updates: the lists refresh after your own actions and on refocus. Live updates belong to part B.
- Typecheck and lint could not be run in the sandbox (no `node_modules`). Nothing in part A was compiled by me.

**Commands to run for Phase 8A (parts 2 to 5)**

```
pnpm install                                   # new deps: @tiptap/*, @aws-sdk/client-s3, @aws-sdk/s3-request-presigner
pnpm --filter @work/api exec prisma generate
pnpm --filter @work/api exec prisma migrate dev   # applies 20270101000000, 20270102000000 and 20270103000000; stop if it proposes a new one
pnpm -r typecheck
pnpm lint
pnpm --filter @work/shared test
pnpm --filter @work/api exec vitest run tests/comments.test.ts tests/collaboration.test.ts tests/attachments.test.ts tests/issue-ops.test.ts
pnpm --filter @work/web test
```

To try uploads by hand: copy the new `S3_*` lines from `.env.example` into `.env`, run `docker compose --profile storage up -d`, and create the bucket as described in `docker-compose.yml`.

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

## Phase 9: accountability and time

**What was built.** Reviews (submit, approve, request changes, history), blockers (raise, resolve, dashboard), work logs with an append-only edit trail, one-running-timer-per-person timers with a worker auto-stop, weekly timesheets, daily updates with a team feed, and the web screens for all of them. Time tracking is for accuracy only: no screen or endpoint ranks, scores or compares people; groups are alphabetical and counts are plain text.

**Migrations (in order).** `20270401000000_review_flow`, `20270402000000_stages_default_on`, `20270403000000_blockers`, `20270404000000_work_logs_timers`, `20270405000000_daily_updates`.

**Choices.**
- **Reviews extend the Phase 7 `reviews` table.** New decision value `requested` (a request entry) and columns `reviewer_id` (member, SET NULL), `requested_by_id` (user, SET NULL), `self_approved`. No second table.
- **Decisions are allowed while the issue is In Review or Testing.** Approval goes through `applyTransition` like every status change. `applyTransition` got one additive optional fifth argument, `options.within(tx)`, so review rows and events commit in the same transaction as the move. Nothing else about it changed.
- **Own work** is the assignee or whoever requested the review. Nobody approves it unless the project setting `allow_self_approval` is on (default off; only owners/admins can change it; audited as `project.self_approval_changed`; self approvals are marked `self_approved`). Changes requested on own work is allowed.
- **Who may decide:** owner/admin; manager in their project; team lead for their team; employee only if named reviewer (pending request's reviewer, else the issue reviewer).
- **Stale approval:** an approval not newer than the last entry into In Progress does not count for Done.
- **Submitting** when review is off is refused (409 `REVIEW_NOT_REQUIRED`); submitting while already In Review records only the request.
- **Blockers:** forward moves refused while any blocker is open (`hasOpenBlocker`), backward allowed. Resolution needs a note. The blocked flag is derived, never stored. Dashboard groups by project or by person (assignee of the blocked issue), alphabetically, with age; private-project blockers are invisible to non-members; archived projects are excluded unless filtered by project.
- **Work logs:** own-only create/edit; soft delete (`deleted_at`); every change is stored in `work_log_edits` with the previous values; only owners/admins correct someone else's log, with a reason, audited `work_log.corrected`. No logging on archived projects, merged issues or for viewers; max 24h per day; no future dates. Never changes the estimate. `member_id` is SET NULL so time outlives the person.
- **Timers:** table holds only running timers, `UNIQUE(member_id)` enforces one per person; a second start gets 409 `TIMER_RUNNING`. Stop deletes the row and creates a log booked on the START day in the workspace timezone (minutes rounded, min 1, capped at 720 and flagged if over 12h). A bare number typed as a duration means hours.
- **Auto-stop:** worker job `autostop-timers` every 5 minutes stops timers older than 12h, books exactly 720 minutes, flags the log `needs_review`, audits and emits `timer.autostopped`. The owner of the log fixes it; fixing clears the flag (an admin correction does not).
- **Timesheets:** weekly per person in the workspace timezone; hours per day and per issue; totals only. `partialView` depends on role, not on data. Own time on issues the person cannot see is one issue-less row; other people's is left out.
- **Daily updates:** one per person per day, editable that day. Readable by the author or by a teammate (shares a team; owners/admins any) who can see EVERY linked issue; no "who is missing" lists.

**Event contract** (written to `outbox_events` in the same transaction; payload has `organizationId`, `issueId`, `actorId` = member id, plus): `review.requested {reviewerIds}`, `review.approved {reviewId}`, `review.changes_requested {reviewId}`, `blocker.raised {blockerId}`, `blocker.resolved {blockerId}`, `timer.autostopped {memberId, workLogId}` (`actorId` null). Note Phase 7 events use `actorUserId`; Phase 9 follows the brief's `actorId`. Names are in `packages/shared/src/accountability.ts`.

**Reuse later.** `emit(tx, orgId, event)` in `accountability.events.ts`; `visibleIssueIds` / `timeReach` in `accountability.access.ts`; `applyTransition(..., options.within)`; `hasOpenBlocker`; shared pure calcs in `time-tracking.ts` (`weekOf`, `workDateOf`, `elapsedMinutes`, `autoStopOutcome`, `buildGrid`).

**Known gaps.**
- Board cards do not show the blocked flag (the board was off limits); the server still refuses forward moves.
- The issue timeline does not list review or blocker events (they are in the activity log).
- A blocker is not resolved automatically when its blocking issue is done.
- Stopping a timer on a project archived since still records the time.
- `jobs/outbox.ts` was not touched: it marks any event processed. Phase 8B must handle the new types.
- No picker for the blocking issue on the raise form; daily update issues are typed as keys.
- Nothing in Phase 9 was type-checked, linted or run (no dependencies installed in the build environment).

**Merge-conflict risks (Phase 8B branch).** `organizations.routes.ts` (own block at the end), `jobs/worker.ts`, `permissions.ts` and its test, `organizations.ts` ACTIVITY_ACTIONS, `packages/shared/src/index.ts`, `schema.prisma` (User/Member/Issue back-relations), `issues.service.ts` (`applyTransition`), `projects.service.ts`, `audit.service.ts` resource type union, `nav.ts`, `topbar.tsx`, `issue-screen.tsx`.
