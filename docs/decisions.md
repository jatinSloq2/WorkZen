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

## Stage 1 follow-ups (after the 7, 8A and 10 merge)

- **Timeline reads status changes from `issue_status_history`** (`historySource` in `timeline.service.ts`): who, when and the reason (`reason` is a new field on `TimelineEntryDto`, shown under the entry). `issue.transitioned` is no longer in `ACTIONS`, so a change is never listed twice; the audit rows are still written. History rows with no "from" are where an issue began (create, clone, the Phase 7 backfill) and are not listed: `issue.created` and `issue.cloned` already say that. Entry ids are `status:<id>`. Moves made before Phase 7 have no history row (the backfill wrote starting points only), so they no longer appear on old issues' timelines.
- **Bulk assign shows a capacity summary before saving, and never blocks.** `POST /workload/assign-check/bulk` (`checkBulkAssign`) takes one person and up to 200 issues. It adds the hours of all chosen issues week by week (the week of each due date) with `projectAssignment`, so three 15 hour issues in one week are 45 hours, not three separate checks. It follows the single check's rules: only open, estimated issues with a due date and no open subtasks add hours; issues already theirs, without hours, Done, merged, in an archived project or not visible to the caller are left out. A caller who may not see the person's hours gets bands only. The bulk bar shows the result as soon as a person is chosen (`BulkAssignCapacityHint`); Apply is never disabled by it. Bulk assign has one assignee, so the summary says "Ann would be over capacity in 2 of 3 weeks", not a count of people. Each week is one `load` call, so a selection spread over very many weeks is slow.
- **The same-card test is concurrent.** `Promise.all` of two `moveStatus` calls: exactly one wins. A second test sends two transition requests at once and asserts what holds in any order: one move on record (history and audit), each answer 200 or 409 `ISSUE_CHANGED`.
- **Test speed.** `argonOptions` in `lib/password.ts` picks 8 KiB and 1 pass only when `NODE_ENV` is exactly `test`; every other value keeps the production profile (19 MiB, 2 passes), pinned by a unit test. Hashes carry their parameters, so old hashes still verify. Test files that never change or delete accounts reuse them: `beforeAll(resetDatabase)` then `beforeEach(resetKeepingUsers)` (workspaces, memberships, invitations, sessions and email are still fresh per test; `registerAndVerify` signs in an existing verified account). Files for sign-up, sign-in, invitations, members, organizations and isolation keep the full reset.
- **Phase 10 UI gaps.** The reject-leave note dialog (`reject-dialog.tsx`) and the calendar rename dialog (`rename-calendar-dialog.tsx`) were already built and wired in this snapshot; nothing was added. The Phase 10 gap lines about bulk assign not warning and about the rejection note are out of date.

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


## Phase 13A: security and admin

Built on `mvp-stage-1`, independent of Phase 8B and Phase 9. Member offboarding (deactivate and bulk reassign) is **deferred to Phase 13B**: it needs Phase 9 and 8B.

### What was built

- **Two-factor authentication (TOTP).** Enrol (password, then secret + QR + manual key, then first valid code, then ten recovery codes shown once), sign-in step, disable, regenerate. Tables `two_factor_secrets`, `recovery_codes`, `two_factor_challenges`, all linked to `users` with `ON DELETE CASCADE`.
- **Sessions.** List, revoke one, sign out everywhere else, under `/auth/sessions`.
- **Audit log screen and export.** The existing `activity_logs` table and `/activity` list gained filters (date range, person, action, type). CSV export, streamed, capped at 100,000 rows, formula-safe, logged.
- **Retention.** `organizations.audit_retention_days` (null = forever, otherwise 365 or more). A worker job in its own file deletes older entries in batches.
- **Personal data export.** `POST /auth/me/data-export` answers with a JSON download, three a day.
- **Ownership transfer** already existed and already has an audit label (`ownership.transferred`). Not rebuilt.

### Choices

- **TOTP is written in the repo** (`lib/totp.ts`, about 100 lines, RFC 6238 SHA-1, 6 digits, 30 s), checked against the RFC test vectors. No TOTP package, so no extra supply-chain risk. The QR code is drawn in the browser with `qrcode`, so the secret never goes to a QR service.
- **Secret storage.** AES-256-GCM, a fresh 12-byte nonce each time, the user id as authenticated data (a value copied to another row will not decrypt). Stored as `v1.iv.tag.ciphertext`. Key: `TWO_FACTOR_ENCRYPTION_KEY`, validated at startup (32 bytes as 64 hex characters or base64).
- **Recovery codes** are `xxxxx-xxxxx` from a 31-character alphabet without look-alikes (about 49 bits). They are stored as an HMAC-SHA-256 keyed with the same key, not a bare hash, because a code is short enough that a plain hash could be brute-forced from a stolen database. A code is spent with `UPDATE ... WHERE id = ? AND used_at IS NULL` and the caller that sees count 1 wins, so two simultaneous requests cannot both spend it.
- **Replay.** `two_factor_secrets.last_used_step` holds the newest accepted 30-second step. A code is accepted only from a step newer than that, compared in the database (`last_used_step IS NULL OR < step`), so two requests with the same code cannot both pass. The window is one step either side.
- **Login flow.** A correct password with 2FA on returns `{ twoFactorRequired: true, challengeToken, expiresAt }` and sets no cookie. Only `POST /auth/login/2fa` creates the session. The challenge is stored as a SHA-256 hash, lives 5 minutes, allows 5 attempts and is single-use. The response for accounts without 2FA is unchanged (`{ user }`).
- **Rate limiting, three layers.** Per challenge (5 attempts), per person (5 wrong codes lock them for 15 minutes across every challenge and every screen, kept in the database so it holds across API instances), and per address (`twoFactorLogin`, `twoFactorManage`). The per-person lock means someone who knows a password can lock the owner out of signing in for 15 minutes. We accept that: they already have the password, and the alternative is unlimited guessing.
- **Enrolment asks for the password** (not in the brief). Without it a stolen session could attach an attacker's authenticator and lock the owner out. Disable and regenerate ask for password and a code, as specified; a recovery code is accepted as the code.
- **Password reset cannot bypass 2FA.** A reset never creates a session, and login always checks for a confirmed secret. A reset also deletes half-finished challenges.
- **Enabling or disabling signs out the other sessions** (not the current one).
- **Audit entries for security events are written once per workspace the person belongs to**, as a `member` entry about their own membership, because the audit log is per workspace and 2FA is per person. Admins of each workspace see them. A person with no workspace has no entry. Entries never hold a secret, a code or a hash.
- **Export.** Keyset paging in batches of 1,000, backpressure respected. The count is taken first: over the cap, the response carries `X-Export-Truncated: true`, `X-Export-Rows`, `X-Export-Total`, and the file ends with a line saying so. The cap is `exportLimits.maxRows` so a test can lower it. The export's own log entry is left out of the file by its id, so a file never contains its own record. (An earlier version bounded the snapshot to "now", which also dropped entries dated in the future; the id is exact.) A UTF-8 byte-order mark is added so Excel reads accents. A failure after the headers are sent destroys the connection so a half file never looks complete.
- **CSV safety.** Every cell goes through `csvCell`: a cell starting with `=`, `+`, `-`, `@`, tab or carriage return gets a leading apostrophe, then normal quoting. Side effect: a text value like `-5` shows as `'-5`. All our columns are text, so this is the safe trade.
- **Date filters are calendar days in the workspace time zone** (`from` and `to` as `YYYY-MM-DD`, both included), converted with `dayRangeInZone` in `packages/shared` (tested across daylight saving).
- **Retention.** The job (`jobs/audit-retention.ts`) runs every 6 hours on its **own queue** (`audit-retention`) so it shares nothing with the other jobs. It deletes in batches of 1,000 and writes one `audit.purged` entry per workspace. Lowering the setting does not delete on the spot; the next run does. The setting change itself is logged with old and new value. Retention values below 365 are refused by the API and ignored by `retentionCutoff`.
- **Personal export.** Direct response, nothing stored, so there is no link to expire. Built from the caller's own rows. Issues and comments use the same `visibleIssues` filter as every issue query, so a private project they lost access to stays out. No other person's email or name appears, and the session list has no token hashes. Each list stops at 10,000 and says so in `truncated`.
- **Sessions are per person, not per workspace**, so they live under `/auth/sessions`, not under an organization. Another person's session id answers 404.

### New environment variables

- `TWO_FACTOR_ENCRYPTION_KEY` (required). Generate with `openssl rand -base64 32`. `pnpm dev` fills it in when it creates `.env` from `.env.example`; an existing `.env` needs it added by hand. **Changing it makes every stored authenticator secret unreadable and recovery codes stop matching**, so keep it stable and back it up like any other secret. Tests set a fixed key in `apps/api/vitest.config.ts`.

### New packages

- `qrcode` and `@types/qrcode` in `apps/web` (QR image in the browser). Nothing new in the API or shared packages.

### Migrations

- `20270501000000_two_factor`
- `20270502000000_audit_retention`

### Known gaps

- Failed second-factor attempts are not written to the audit log (only successes and changes), to keep the log free of guessing noise. The lock and the limiter handle that.
- A person with no workspace has no audit trail for 2FA changes.
- No "remember this device" and no WebAuthn or SMS. TOTP only.
- Admins cannot reset another person's 2FA. A lost device without recovery codes needs a developer (clear the person's `two_factor_secrets` row). Worth a Phase 13B admin action.
- The retention job and export were not run against a real database in this change (see the report).
- Web has no component tests for the new screens.

### Merge-conflict risks

- `apps/api/src/jobs/worker.ts`: one import and one `await startAuditRetentionJob();` line just above the "Worker started" log. 8B edits this file too.
- `apps/api/src/modules/organizations/organizations.routes.ts`: one import, one `org.use('/activity', createAuditRouter())` block, and the activity list now validates with `auditListQuerySchema` (it was `activityListQuerySchema`).
- `apps/api/src/modules/auth/auth.service.ts`, `auth.controller.ts`, `auth.routes.ts`: `login` now returns `{ user }` or a challenge. Phase 9 should not rely on `login` returning a bare user.
- `packages/shared/src/organizations.ts` (`ACTIVITY_ACTIONS`), `permissions.ts` and `permissions.test.ts`: appended blocks at the end of each list. Add 8B and 9 entries below them.
- `apps/api/prisma/schema.prisma`: new models at the end, three back-relation lines on `User`, one column on `Organization`. Migrations 202705xx sort after every existing one; if another branch also uses 202705xx, rename by timestamp before merging.
- `apps/web`: the activity page was changed in place; `profile/page.tsx` gained a Security card at the end.


## Phase 8B: notifications

### What was built

- Tables, module `modules/notifications` (routes, controller, service, repository, validators, plus access, fanout, handlers, events, email, digest, reminders, realtime), pure helpers and Zod schemas in `packages/shared/src/notifications.ts`, the permission `notifications.use`.
- Web: bell and badge in the top bar, Inbox screen, Settings > Notifications, public `/unsubscribe` page.
- Worker: outbox handlers (`dispatchNotificationEvent` called from `handleOutboxEvent`), queue `notification-email`, repeatable jobs for deadline reminders (30 min), digests (15 min), a sweep of stuck emails (5 min) and token purge (daily).
- Socket.IO server (`realtime/`), attached in `server.ts`.

### Event contract (shared with Phase 9, do not rename)

`review.requested {reviewerIds}`, `review.approved {reviewId}`, `review.changes_requested {reviewId}`, `blocker.raised {blockerId}`, `blocker.resolved {blockerId}`, `timer.autostopped {memberId, workLogId}`. Every payload also has `organizationId`, `issueId`, `actorId` (a member id). New in this phase: `comment.created`, `mention.created`, `issue.assigned`, `time_off.requested {approverIds}`, `time_off.decided {decision}`. The existing `issue.status_changed` keeps its `actorUserId`. The outbox row's `organizationId` is the authority; the payload's is not trusted.

### Choices

- Review and blocker are one kind each; `data.event` says which. `review.requested` goes only to `reviewerIds`.
- Recipients: subscribers, assignee, reporter, reviewers, minus the actor. A mentioned person gets `mention`, not also `comment`. Assignment goes to the new assignee only. `timer.autostopped` goes to the stopped member.
- No text is stored. The summary is built on read from the live issue, after the access check.
- Access is checked when creating, and on every read, push and email. Losing access to a private project hides old rows and stops email and push.
- Quiet by default: in-app on for everything; email on only for mention, assignment, review, and time-off kinds. Quiet hours delay email only (inbox and push stay immediate), default off, evaluated in the person's chosen zone (default: the workspace zone).
- A digest (daily at 08:00, weekly from Monday 08:00, local) replaces instant email. Empty digests are skipped.
- Reminders: assignee only, from 08:00 workspace-local, once per issue per member per day (`dl:<issueId>:<date>`), overdue repeats daily, never changes status.
- Email: BullMQ job per row, 5 attempts, exponential backoff from 5 s, claim by compare-and-set so a retry never sends twice, `dead` after the last attempt, stable Message-ID. Unsubscribe confirm page requires a click so link scanners cannot spend the token.
- Realtime: the worker publishes ids only on Redis; the API process re-checks access, then emits to `user:<id>` only (never a project room). The web app uses polling plus refetch on focus, not a socket client.

### Reuse later

`createNotifications` (the only way to create one), `accessWhere` and `visibleProjectIds` (notifications.access), `record*` and `relayEvents` (notifications.events, call inside the transaction, relay after commit), `authenticateSocket`, and the pure helpers in `packages/shared/src/notifications.ts`.

### Known gaps

- Small duplicate window if the worker dies between the SMTP send and the database update (the stable Message-ID lets mail clients collapse it).
- Web has no live socket client; the bell can lag up to a minute.
- A real Socket.IO connection is not covered by tests; the authenticator and the push check are.
- Inbox shows no grouping and no per-project mute.

### Merge-conflict risks

`schema.prisma` (back-relations on OrganizationMember, Issue, Project, and models at the end), shared `index.ts` and `permissions.ts` (appended), `organizations.routes.ts`, `jobs/worker.ts`, `jobs/queues.ts`, `jobs/outbox.ts`, `server.ts`, `app.ts`, comments, issues and time-off services, `tests/helpers.ts`, `tests/fake-queues.ts`, `topbar.tsx`, `nav.ts` and `middleware.ts`. Phase 9 migrations must sort after `20270303000000`.

## Phase 13B: member offboarding and admin-initiated two-factor reset

### Job 1: the 8B and Phase 9 contract check

`tests/notification-contract.test.ts` drives the real Phase 9 endpoints (submit a review, approve, request changes, raise and resolve a blocker) and the real `autoStopTimers()` job, drains the outbox through `handleOutboxEvent`, and checks who gets which notification: the named reviewers, the issue's people, the timer's owner; never the actor; nothing for someone who cannot open the project. Reading the emit sites against the 8B schemas found no mismatch (`actorId` is a member id on Phase 9 events, `actorUserId` on Phase 7 events, and the 8B handlers already read each one correctly), so no 8B handler was changed. The tests were written but not run here.

### Job 2A: offboarding

- `GET /organizations/:orgId/members/:memberId/offboarding` (preview) and `POST .../offboard` (execute), permission `members.offboard` (owner and admin). The service also applies `canManageRole`: only the owner offboards an admin, nobody the owner, nobody themselves (404 for another workspace's member).
- The preview counts everything and lists only what the caller may open (private projects the caller cannot open are counted in `hidden`). Owners and admins open every project, so that branch has no end-to-end test.
- Execute validates every choice first, then does everything in ONE transaction: new project owner or manager for each project they run, issue reassignment through the existing assign path (`issues.writeAssignment`, extracted from `assign`; history and notifications as usual, status never changes), pending review requests re-asked of a chosen reviewer or the project manager (a new `requested` entry whose "asked by" is the caller), the running timer stopped into a work log flagged `needsReview`, pending time off they requested cancelled, team lead roles and memberships ended, then the EXISTING `members.remove` (given the transaction, no second removal path), then sessions revoked, then one audit entry `member.offboarded` with counts. Outbox events are relayed after commit.
- Errors: 409 `MEMBER_RUNS_PROJECTS` while they run a project without a new runner, 422 `CHOICE_REQUIRED`, 422 `REVIEWER_INVALID`, 409 `TOO_MANY_ISSUES` (over 500 open issues), 403 `OFFBOARD_SELF`/`OFFBOARD_OWNER`/`FORBIDDEN`, 404 `MEMBER_NOT_FOUND` (also the answer to a second call).
- Pending time off they would decide needs nothing: approvers are worked out when a request is decided.

### Job 2B: two-factor reset

- `GET/POST/DELETE .../members/:memberId/two-factor-reset`, permission `members.reset_2fa`. An admin cannot reset an admin or the owner; the owner can reset an admin; nobody resets themselves. A person without two-factor gives 409 `TWO_FACTOR_NOT_ENABLED`; a second request while one waits gives 409 `RESET_PENDING` (also enforced by a unique key on `pending_user_id`).
- The person is emailed (who asked, when it takes effect, a cancel link with a random single-use token stored as a SHA-256 hash). The link opens `/two-factor-reset/cancel?token=...`, which asks for a click and posts to the public `POST /api/v1/two-factor-resets/cancel`.
- It can also be cancelled by an owner or admin, or by signing in with a valid second factor.
- Worker job `jobs/two-factor-resets.ts` (own queue, every 5 minutes, one line at the end of the worker's job list) calls `applyDue`: it removes the secret, recovery codes and challenges and revokes every session. Afterwards sign-in is by password alone. The person is not forced to enrol again (no such step exists); the email asks them to turn it on again.
- Every step is audited in EVERY workspace the person belongs to. Only the requesting workspace sees who asked.
- Table `two_factor_resets` (migration `20270801000000_two_factor_resets`): user (ON DELETE CASCADE), organization requested from (CASCADE), requested by (single-column FK, SET NULL; the tenant match is checked in code), token hash, effective at, status, timestamps.

### Environment

`TWO_FACTOR_RESET_DELAY_HOURS` (default 48, minimum 1).

### Choices and deviations

- The existing removal is a hard delete of the membership row, so after offboarding comments, work logs, blockers and history stay but show "Former member" instead of the name. A second, soft-delete removal path would have been a bigger change; the existing path was reused as asked.
- Sessions belong to the user, not to a workspace. They are revoked only when the person has no other workspace; otherwise the deleted membership already locks them out of this one.
- Offboarding does not emit `timer.autostopped` (the existing manual stop does not either); the work log is flagged for review and its audit entry is `timer.autostopped`.
- Open issues in archived projects are not reassigned; they become unassigned and are counted in the preview.

### Known gaps

- Type check, lint, tests and `prisma migrate dev` were not run when this was written (no dependencies installed in the build environment).
- No separate "reset pending" badge on the member row: the notice and the cancel button are inside the Reset two-factor dialog.
- The offboard dialog lists up to 100 members in its pickers.

### Merge-conflict risks

`schema.prisma` (back-relations on User, Organization, OrganizationMember; model at the end), shared `index.ts`, `permissions.ts`, `permissions.test.ts`, `organizations.ts` (activity actions), `organizations.routes.ts`, `jobs/worker.ts`, `config/env.ts`, `middleware/rate-limit.ts`, `app.ts`, `two-factor.service.ts` (one call after sign-in), `issues.service.ts` (`writeAssignment`), `members.service.ts` (`remove` takes an optional transaction), `members-tab.tsx`, `members/api.ts`, `middleware.ts`, `.env.example`. Migrations must sort after `20270502000000` and use `202708xx`.

## Phase 12B-3: owner data export

### What was built

- Table `data_exports` (migration `20271401000000_data_exports`). The owner asks for an export; a worker job builds one ZIP of CSV and JSON files plus a README; the owner downloads it with a signed link.
- Endpoints under `/organizations/:orgId/data-exports`, all behind the new permission `data.export` (owner only). Admins are refused (403), strangers get 404.
- Worker file `jobs/data-exports.ts` (own queue `data-export`, concurrency 1, one line at the end of the worker's job list). It holds the build job and the purge job (every 10 minutes).
- Web: "Data export" under settings (`/settings/data-export`), owners only, with request, list, download, expiry date, loading, empty and error states.

### Rules enforced

- **One at a time, by the database.** `data_exports.active_organization_id` is UNIQUE and nullable. It holds the organization id while the export is queued or running and NULL otherwise. Two simultaneous requests leave exactly one active row; the other gets 409 `EXPORT_IN_PROGRESS` (a unique violation is mapped to 409 too). Requests first take `SELECT ... FOR UPDATE` on the organization row so the answers are clean.
- **Two a day.** Requests in a rolling 24 hours are counted, failed ones included. The third gets 429 `DATA_EXPORT_LIMIT`. The list returns `canRequest`, `blockedReason` and `nextRequestAt`.
- **Download.** `POST /:exportId/download` checks the permission and the status, then creates a fresh signed link valid for the smaller of 24 hours and the time left before the file expires. Each call writes `data_export.downloaded`. 409 `EXPORT_NOT_READY`, 410 `EXPORT_EXPIRED`.
- **Retention.** Files live 7 days after the build finished. The purge job deletes the file, marks the export `expired` and writes `data_export.expired`.
- **Stuck jobs.** Queued or running for more than an hour: the purge job marks it failed, which frees the slot. Queued for over 2 minutes: the purge job puts the job on the queue again. A late-finishing build finds its row already failed and deletes its own file.
- **Failure.** A compare-and-set to `failed` stores a safe error text (only `ExportError` messages verbatim, anything else gets a generic text), frees the slot, writes `data_export.failed` and an outbox event `data_export.failed` in the same transaction.

### What the ZIP holds

`README.txt` (every file and column), `manifest.json` (row counts), `workspace.json`, and CSVs for members, departments, teams, team members, projects, project members, project teams, milestones, issues, custom fields, issue custom field values, labels, issue labels, comments (plain text, deleted ones left out), time off, holiday calendars, holidays, work logs (deleted ones left out), reviews and blockers. People are referred to by member id.

Private projects are included. The `requested` and `completed` audit entries carry `includesPrivateProjects: true`, `privateProjects` (a count) and `includesAttachments: false`.

Never included: password hashes, sessions, two-factor secrets and recovery codes, token hashes, notification rows, billing and payment data, unsubscribe tokens, other organizations' data. Every query has an explicit `select` and is scoped by `organization_id`; there is no `include`.

### Choices and deviations

- A fifth audit action, `data_export.failed`, was added to the four asked for.
- Attachments are NOT in this version (said in the README and here). Files are not copied; only metadata would be possible later.
- The ZIP is built with `archiver` into a temporary file, then uploaded with the new `ObjectStorage.putStream(key, stream, contentType, contentLength)`. A temp file gives S3 a content length without adding `@aws-sdk/lib-storage`. Entries are appended one at a time and awaited, because archiver starts every appended stream at once and does not pass on source errors.
- Rows are read in keyset batches of 500 by `id`. CSV uses `csvRow` from `lib/csv.ts` (formula-safe), with a BOM.
- The failure notice is a new notification kind `data_export`. It goes to the current owner (role owner), not the requester, has no error text, and email is on by default. Handler `notifyDataExportFailed` lives in `modules/workspace-export/`; the only edit to 8B code is one line at the end of `HANDLERS`.
- The module is named `workspace-export` so it does not clash with the 13A personal export in `modules/data-export`.

### For later work to reuse

`runDataExport`, `purgeDataExports`, `failDataExport` (`jobs/data-exports.ts`), `enqueueDataExport` (`jobs/queues.ts`), `ObjectStorage.putStream`, `EXPORT_FILES` (shared `data-export.ts`; the README is generated from it, so a new file needs one entry there plus one source in the job).

### Known gaps

- Type check, lint, tests and `prisma migrate dev` were not run (no dependencies in the build environment). `pnpm-lock.yaml` is not updated: run `pnpm install` after adding `archiver` and `@types/archiver`.
- No attachments. No per-file download progress.

### Merge-conflict risks

`schema.prisma` (back-relations on Organization and OrganizationMember, model at the end), shared `index.ts`, `permissions.ts`, `permissions.test.ts`, `organizations.ts` (activity actions), `notifications.ts` (new kind), `notifications.handlers.ts`, `notifications.dto.ts`, `organizations.routes.ts`, `queues.ts`, `worker.ts`, `storage.ts`, `fake-storage.ts`, `fake-queues.ts`, `nav.ts`, `apps/api/package.json`. All edits are appended at the end of their lists.


## Phase 11A: search and the filter builder

Global search and a nested issue filter, server and web. Reports (organization, project, team, employee) are Phase 11B and are not here. No new table, no new permission, no new dependency.

### What was built

- **Search** (`GET /organizations/:orgId/search`, `apps/api/src/modules/search`): issues (key, title, description), projects (key, name), people (name, designation, skills, and email for those who may manage members) and comments (plain-text body). Grouped by kind, ranked, paged with exact totals, matching text returned as parts and never as HTML. A typed issue key (`WEB-12`, any case, or an old key from a move) comes back as `jump`.
- **Filter builder, server** (`apps/api/src/modules/issue-filter`, `packages/shared/src/filter.ts`): a filter tree, validated by Zod and an operator whitelist, compiled to Prisma `where` clauses. Used by the issue list (`?filter=`) and by search.
- **Filter builder, web and search page** (`apps/web/src/features/search`): a builder dialog, chips, the search page at `/w/:slug/search`, a "Search" navigation entry, and "Search everything" plus key jump in the command palette. The filter lives in the `filter` URL parameter, so a link reproduces the same list.

### Choices

- **Prisma full-text worked on paper, not yet on a database.** Prisma 6.19 supports `@@fulltext` and the `search` filter on MySQL without a preview flag, so the schema has `@@fulltext([title])` and `@@fulltext([description])` on `Issue` and `@@fulltext([bodyText])` on `Comment`, and the SQL in `20270601000000_search_indexes` is what `prisma migrate dev` would write. Whether the `search` filter works through our MariaDB driver adapter (`engineType = "client"`) could not be checked without running anything. If `tests/search.test.ts` fails on the first search with a Prisma error about a full-text index or an unsupported filter, the fallback is in one place: `titleMatch`, `descriptionMatch` and `commentMatch` in `search.repository.ts`; return the `like` form for every plan.
- **Text matching has two forms** (`planTextMatch` in `packages/shared/src/search.ts`). Words of three letters or more that are not InnoDB stop words use full-text, each word required and matched as a prefix (`+login* +bug*`). Anything shorter or very common ("ui", "the") falls back to a substring match, because the index cannot find those. The boolean text is built only from words reduced to letters, digits and underscores, so a typed `+`, `-`, `"`, `(` or `*` can never reach the database as an operator.
- **Ranking without a score.** Prisma cannot order by a condition, and `_relevance` needs an index on exactly the ordered columns. Instead each kind is a short list of disjoint groups, each its own query: an exact key or title first, then titles containing the words, then descriptions only. `pageAcross` counts every group, then fetches only the groups that overlap the requested page. Totals are exact (they are the same counts) and no query loads more than one page. Inside a group the order is most recently updated first.
- **Projects and people use substring matching**, not full-text: there are few of them per workspace, and their text lives across joined tables.
- **Visibility is never rebuilt.** Search starts every query from `issues.visibleTo` and `projects.visibleTo`; comments go through their issue. Nothing hidden reaches an item, a total or a count, and a hidden key answers exactly like a key that does not exist (the jump uses `loadVisible`, whose 404 is the same for both).
- **What search leaves out:** trashed issues, issues merged into another (their comments were copied to the target in Phase 8A), issues of archived projects (unless `includeArchived=1` or a `projectId` is chosen), and deleted comments. A typed key does open a merged issue or one in an archived project, as the issue page does.
- **People results follow the people list.** Every member can see every member, so a member who is only in a private project is found like anyone else. A result carries no project information. Emails are searched and shown only with `members.manage`.
- **A bad filter is 400, not 422.** The list's other parameters answer 422 as before. A filter problem is `400 INVALID_FILTER` with one message per problem keyed by its place in the tree (`filter.children.1.operator`). The messages never depend on whether an id exists.
- **The filtered list does not touch the list service.** The filter is mounted in `organizations.routes.ts` before the issues router as `org.get('/issues', ...issueFilteredListRoute)`. It answers only when `?filter=` is present and otherwise calls `next('route')`, so the existing list is untouched. Its `where` for the plain parameters mirrors `issues.service.list` on purpose (new files only); `tests/issue-filter.test.ts` checks that an empty filter returns the same issues, order and total as the existing list for twelve parameter sets.
- **"Overdue"** is due before today in the organization's timezone and not in a Done category. Created and updated days are converted with `zonedDayStart` (midnight in the workspace's zone, correct across daylight saving), so "created today" means the workspace's today.
- **"Is not" includes empty.** `assignee is_none_of` and similar keep issues with no assignee, `epic is_none_of` keeps issues with no parent. SQL `NOT IN` would drop them, so the compiler adds them explicitly.
- **A checkbox "no" also means never set**, as in the list's own custom field filters.
- **Ids that do not exist match nothing**, so a filter cannot probe for hidden items. Only a custom field id is validated (custom fields are workspace-wide and visible to every member), and an unknown one is a 400.

### The filter tree

```
{ "type": "group", "op": "and" | "or", "children": [ group | condition, ... ] }
{ "type": "condition", "field": "status", "operator": "is_any_of", "value": ["<id>"] }
```

The root is always a group. Limits (`FILTER_LIMITS`): groups nest 3 levels (the root counts), 25 conditions, 60 nodes, 4000 characters, 50 values per condition, 100 characters of text. An empty group, at any level, asks for nothing. The full field and operator table is in `docs/api.md`; it lives in code as `BUILTIN_FILTER_FIELDS` and `CUSTOM_FIELD_OPERATORS`, which are also what the builder reads, so the dialog can only offer what the server accepts. Custom fields are `cf:<fieldId>`; the shared Zod schema checks their shape and the server, which knows the workspace's fields, checks the operator and value against the field's type (`validateFilterTree` with a field map).

### Indexes and the query plan

New (all in `20270601000000_search_indexes`): `issues(organization_id, updated_at)`, `issues(organization_id, created_at)`, `issues(organization_id, type_id)`, `custom_field_values(field_id, number_value)`, `custom_field_values(field_id, date_value)`, and the three FULLTEXT indexes. Reasoning, without running anything:

- Every issue query starts with `organization_id = ?`, so it begins on an organization-prefixed index: `(organization_id, project_id, status_id)` for project and status filters, `(organization_id, assignee_id, status_id)` for people, `(organization_id, due_date)` for due dates, `(organization_id, updated_at)` for the default sort and "updated", `(organization_id, created_at)` for "created", `(organization_id, type_id)` for types. Visibility adds `deleted_at` and `merged_into_id`, which already have organization-prefixed indexes.
- Labels and custom values are `EXISTS` subqueries on small link tables keyed by issue. A custom number or date filter starts at `(field_id, value)`.
- `title contains` and `text contains` are substring matches and scan the organization's visible rows; they are the slowest filters and are meant to be combined with others. Search uses FULLTEXT instead.
- A full-text query gets its candidate rows from the index and then applies organization, visibility and the other conditions to them. Counts and pages use the same `where`, so a page costs one count and one fetch per group.
- No N+1: every list is a single query with its relations selected, never one query per row. One search request makes about ten queries (a pinned-id lookup and two group counts per kind, plus one fetch per group on the page). The page size is capped at 50 for search and 100 for the list, the "all" view shows 5 per kind.
- Adding a FULLTEXT index to an InnoDB table rebuilds it and blocks writes while it runs. Run the migration off-peak on a large database.

### Web

- `IssueFilterControl` (button, chips, dialog) is mounted in the existing issue list with one import, one hook call, one line in the query object and one line in the toolbar (`issue-list.tsx`), and `IssueQuery` gains an optional `filter`. The list's own filters keep working beside it.
- `filter-model.ts` holds the builder's logic without React (tree edits, field and operator changes, URL form, wording), tested in `filter-model.test.ts`.
- The search page keeps the query, the kind tab, the page and the filter in the URL.
- The command palette shows "Search everything" (with what was typed), and a typed key puts its issue first so Enter goes there. A "Search" entry was added to the navigation.

### Known gaps

- Whether the Prisma `search` filter works through the MariaDB driver adapter is unverified (see Choices). The InnoDB stop word list and minimum word length (3) are assumed to be the defaults.
- The project picker in the builder loads the first 100 projects; the issue picker for parent and epic searches by key or words.
- Chips look up names of people, issues and projects for the ids a filter uses; an unknown id shows as a short id.
- The list's `where` for its own parameters exists twice (the list service and `issue-filter.service.ts`). When the list service is next changed, extract it once and use it from both.
- Comment results open the issue, not the comment.
- Search loads whole descriptions for the issues on a page to cut a snippet.
- Saved views are not built, by design.
- Typecheck, lint and tests could not be run in this environment (no dependencies installed).

### Merge-conflict risks

- `apps/api/src/modules/organizations/organizations.routes.ts`: an import block, one line after the reactions mount and one after `/workload`. Other branches also add mounts here.
- `apps/api/prisma/schema.prisma`: index lines in `Issue`, `Comment` and `CustomFieldValue`. Phase 9 and 13A may add fields to the same models.
- `packages/shared/src/index.ts`: two export lines at the end.
- `apps/web/src/features/issues/issue-list.tsx` (four lines) and `apps/web/src/features/issues/api.ts` (`IssueQuery`).
- `apps/web/src/features/navigation/nav.ts` (one item, one import), `palette-model.ts` and `command-palette.tsx` (the 8B and Phase 13A work may also touch the palette). The top bar is untouched: add the search box there at merge time and point it at `/w/:slug/search?q=`.
- Migration `20270601000000_search_indexes` is in the 202706xx range; other branches use their own ranges.

### Commands to run

```
pnpm --filter @work/api exec prisma generate
pnpm --filter @work/api exec prisma migrate dev     # applies 20270601000000_search_indexes; it must report the schema in sync, and must not propose a new migration
pnpm -r typecheck
pnpm lint
pnpm --filter @work/shared test
pnpm --filter @work/web test
pnpm --filter @work/api exec vitest run tests/issue-filter.compiler.test.ts tests/issue-filter.test.ts tests/search.test.ts tests/issues.test.ts tests/issue-ops.test.ts
```

To check the indexes by hand: `SHOW INDEX FROM issues WHERE Index_type = 'FULLTEXT';` should list `issues_title_idx` and `issues_description_idx`.

## Create-issue refactor

Refactor only: no feature, no migration, no endpoint, no change in behaviour. One function now writes a new issue.

### What `issues.service.create` did before, in order

Before the transaction (reads and checks, with the shared client):

1. Permission `issues.create`: checked by the route (`requirePermission('issues.create')`), before `create` runs. Body validation (`createIssueSchema`) runs before that.
2. `resolveType`: the given type, else the first type by position; 422 `typeId` when none.
3. `assertEpicOnTop`: an epic cannot have a parent (422 `EPIC_CANNOT_HAVE_PARENT`).
4. Parent, when `parentId` is given (`resolveParent`): visible to the caller (404 `ISSUE_NOT_FOUND`), not merged (409), in the given project (422), hierarchy depth within `MAX_HIERARCHY_DEPTH` (422 `HIERARCHY_TOO_DEEP`), fewer than `MAX_SUBTASKS` children (409 `SUBTASK_LIMIT`). The project is then the parent's project.
5. Project visibility (`visibleProjectsTo`, 404 `PROJECT_NOT_FOUND`) and not archived (409 `PROJECT_ARCHIVED`).
6. Status: the default workflow's statuses (500 `ISSUE_SETUP_MISSING` when none), the given one or the first (422), and its category must be Backlog or To Do (422).
7. Assignee (`resolveAssignee`): the `issues.assign` scope (403), a member of the workspace who can create issues and can see the project (422), then the scope rules (self, team lead, project).
8. Reviewer (`resolveReviewer`): a member who has `work.approve` and can see the project (422).
9. Labels (`resolveLabels`): all must belong to the workspace (422).
10. Custom fields: `customFields.prepare` (fields that apply to the project) and `assertRequiredOnCreate` (422 `CUSTOM_FIELD_REQUIRED`).

Inside ONE transaction (this is what `createIssueWithin` does now, in the same order):

1. `nextIssueNumber`: `UPDATE projects SET issue_counter = issue_counter + 1`, then read it. The update takes the row lock on the project, so concurrent creates queue up and numbers have no gaps; the lock is held until the commit.
2. The issue row (`createIssue`), reporter = the acting member.
3. Label links (`replaceLabels`).
4. Custom field values (`customFields.save`).
5. The status history starting point: `fromStatusId` null, `toStatusId` the new status, actor = the user.
6. Audit entry `issue.created` (metadata: `key`, `title`, `project`, `parent`).
7. With an assignee: audit entry `issue.assigned`, then the assignment outbox event (`recordAssigned`). It is the only outbox event a create writes.

After the commit: `relayEvents(outboxIds)`, then `get(ctx, id)` builds the response.

### What the template module repeated

`createIssuesFromTemplate` did its own checks and planning (membership, `issues.create`, project, template scope, variables, per-node type, labels, custom values with inheritance from the first issue) and then copied write steps 1 to 7 for every issue in its own transaction. Differences it had on purpose: the audit entry also holds `template`, reviewer and start date are empty, only the first issue gets the assignee, and the parent is a row of the same uncommitted transaction (so it could not use `resolveParent`; depth is checked by tree level instead).

### What changed

- New file `apps/api/src/modules/issues/issues.create.ts` with `createIssueWithin` (steps 1 to 7 above, moved as they were).
- `issues.service.create` still does checks 2 to 10, opens one transaction, calls `createIssueWithin`, relays the outbox ids and returns `get(ctx, id)`. Errors, messages, response and the order of side effects are the same.
- `createIssuesFromTemplate` still plans and checks as before and calls `createIssueWithin` for the root and every subtask inside its single transaction (its own or the caller's). Its public signature is unchanged. The audit entry carries `template` through `source`.
- No permission check moved. `createIssueWithin` does none; its callers do, as before.

### The function

```ts
createIssueWithin(tx: Prisma.TransactionClient, params: CreateIssueWithinParams): Promise<CreatedIssue>

CreateIssueWithinParams = {
  organizationId: string;
  actor: { userId: string; memberId: string };      // user: history and audit; member: reporter and events
  project: { id: string; key: string; name: string };
  typeId: string;
  statusId: string;                                 // a starting status, checked by the caller
  parentId: string | null;                          // may be a row created earlier in the same tx
  title: string; description: string | null;
  priority: IssuePriority;
  startDate: Date | null; dueDate: Date | null; estimateHours: number | null;
  assignee: { id: string; user: { name: string } } | null;
  reviewerId: string | null;
  labelIds: string[];
  customValues: customFields.PreparedValues;        // from customFields.prepare
  source?: Record<string, string | number | boolean | null>; // extra keys for the issue.created entry
}
CreatedIssue = { id: string; key: string; number: number; title: string; outboxIds: string[] }
```

It never opens a transaction. It trusts its parameters: the caller must already have checked permission, visibility, the parent, the status, the assignee, the reviewer, the labels and the required custom fields. The caller calls `relayEvents(outboxIds)` after ITS transaction commits.

**Rule: any feature that creates issues in bulk or on a schedule calls `createIssueWithin`; nobody repeats its steps.** Recurring tasks and CSV import use it inside their own transaction and relay the outbox ids afterwards.

### Choices and known gaps

- Resolving and checking stays outside `createIssueWithin` because most of it reads through the shared client and cannot see an uncommitted parent. That also means a bulk caller must do its own checks. The parent's depth and child limit are checked before the transaction in `create` and by tree level in the template; a future bulk caller must check them too.
- **Clone is a second place that writes new issues** and was not changed (`issues.transfer.service.ts`, `clone`). It copies a subtree with its own numbering and history steps, copies custom values with `copyValues` and writes no `issue.created` entry (it writes `issue.cloned`), so routing it through `createIssueWithin` would change its rows and needs its own decision. Move only renumbers existing issues and creates none. Until clone is moved, "exactly one place" is true for create, the template and everything built after this; clone is the remaining copy.
- An outbox event exists only for issues with an assignee, as in `create` before. "An outbox row for each issue" is therefore tested for assigned issues.
- A `Phase 12A-1` section is mentioned in older comments and in the task brief but this file has none; nothing here depended on it.
- Type check, lint and the tests could not be run (no dependencies installed and installs were not allowed).

### Commands to run

```
pnpm -r typecheck
pnpm lint
pnpm --filter @work/api exec vitest run tests/issue-create-within.test.ts tests/issues.test.ts tests/issue-ops.test.ts tests/hierarchy.test.ts tests/workflow.test.ts tests/custom-fields.test.ts tests/notifications.test.ts tests/issue-templates.test.ts
pnpm --filter @work/api test
```

## Phase 11B: reports

- **Reports are about how work flows, never about people.** No report ranks, scores, orders or compares people, in the API, the CSV or the screen. Projects are listed alphabetically, never by size. A test scans every report response (JSON and CSV) for rows about anyone but the requester. No endpoint takes a person id.
- **Person filters are refused** in the organization, project and team reports (`422 REPORT_FILTER_PERSON`): a filter on assignee, reporter, reviewer or a `person` custom field would turn a team report into one person's report. They are allowed in "Mine", which is only the requester's own numbers.
- **"Mine" shows only the requester.** `memberId` is accepted only to answer `403 REPORT_OWN_ONLY` when it is not the caller. A manager asking for someone else's report gets 403 (404 for any person route, which does not exist).
- **Open question for the owner: do managers need a per-person view?** It was not built. If the owner believes one is needed, it should be decided deliberately, with the purpose, who sees it, and how it avoids becoming a scoreboard.
- **How it is computed.** One pinned connection per request holds two MySQL temporary tables. `scope` gets the ids of the issues that match one Prisma `where` (organization, the Phase 11A visibility helper, not merged away, the project archive rule, project or team scope, and the 11A filter through `resolveFilter`), copied in keyset batches of 5,000. `flow` is built with one `INSERT ... SELECT` (category, assignee, created, first start, completion, due date, estimate). Every measure is an aggregate query over `flow`; median and 85th percentile use window functions. No issue rows are read into memory. There is no second filter parser, and the visibility rules are the issue list's.
- **Definitions.**
  - *Completed*: the issue is done now and its last move into a Done-category status is in the range. A reopened issue is not counted until it is done again. A done issue with no history is counted separately as `completionUnknown`.
  - *Cycle time*: from the first move into an In progress-category status to completion, in days. Completed issues never started are counted in `cycleTimeMissing`.
  - *Review turnaround*: each decision (approved or changes requested) in the range, measured from the earliest open request before it.
  - *Overdue*: an open issue with a due date before today in the organization's time zone. *Overdue rate* is overdue over open issues that have a due date.
  - *Share with owner*: open issues that have an assignee.
  - *Estimate against logged*: issues completed in the range with an estimate; logged is all live work logs on them.
  - *Burn-up*: cumulative created and cumulative completed at the end of each period.
- **Small groups.** A figure over fewer than 5 issues or people (`REPORT_MIN_GROUP`) shows its count only (`suppressed: true`); averages, percentiles and ratios are null. The team capacity ratio is hidden for teams with fewer than 5 people who have capacity; hours are still shown. "Mine" is exempt, since it is the person's own numbers.
- **Visibility.** Only issues the requester may open are counted, so private projects never appear in totals, and a viewer sees what they could list. `partialView` tells the screen when work was left out. Merged-away issues are excluded, and trashed issues follow whatever the shared visibility helper does for the issue list (this was not re-verified against a running database). Archived projects are left out of organization and team totals and are reported only when asked for by id, as the issue list does.
- **Time.** Periods are worked out in the organization's time zone: weeks run Monday to Sunday and are clipped at the range edges; months are calendar months. A range is at most 366 days. Today and overdue use the same zone.
- **Team capacity** is per day for the team as a whole, from Phase 10's workload rules (capacity entry, working days, holidays, approved leave). Planned work is the estimated hours of open leaf issues due that day. Issues due without an estimate are counted, never treated as zero. People are never listed by load.
- **CSV** goes through `lib/csv.ts` (formula safe). The audit entry `report.exported` stores the report name, scope, dates, grouping and the filter, never any content. Exports share the issue export's limit of 5 per hour per user. Views are limited to 60 per 5 minutes.
- **Permissions.** `reports.view` already existed. Added `reports.organization` (owner, admin, manager: all) and `reports.team` (owner, admin, manager: all; team lead: own teams).
- **No migration.** The reports use existing indexes on issues, status history, reviews, blockers and work logs. This was reasoned, not measured with EXPLAIN (the database was not run); the first slow query seen in practice should be looked at before adding an index.
- **Charts** are small hand-written SVG, since the web app has no chart library. Every chart has a text summary and a table of its figures.

## Gaps job 1: blocked flag, timeline sources, issue pickers, export button state

No migration. No new package or env var.

### 1. Blocked flag on the board and the list

- `IssueSummaryDto.blocked: boolean` (shared). The board and the list are the same data (`GET /issues`), so one field serves both, and so do the issue detail, its subtasks and saved-filter lists.
- Derived, never stored, never a status. The rule is the workflow's: an issue is blocked while it has an unresolved row in `blockers`. `openBlockerIssueIds(orgId, ids)` in `workflows/workflows.blocked.ts` asks it for a whole page in ONE query (`findMany … distinct issueId`), called once per list, once per detail and once per saved-filter list: no N+1 (tested by counting calls). It sits in its own file, not in `workflows.hooks.ts`, because `workflow-blocked.test.ts` replaces that module with a one-function mock.
- Visibility: the lookup is only given ids of rows that were already read with `visibleTo(ctx)`, so the flag says nothing about an issue the person cannot open. A non-member gets neither the row nor the flag; the detail answers 404.
- Web: `BlockedBadge` (words "Blocked" plus an icon, with an explanatory title, never colour only) on the board card (also in the card's accessible name) and on the list row.
- A refused forward move: the transition rules are unchanged (`409 ISSUE_BLOCKED`, "KEY is blocked. Resolve the blocker before moving it forward"). `performMove` now marks that refusal (`blocked: true`) and the board shows the server's sentence in a toast that stays 12 seconds with an "Open issue" action, and announces it to screen readers. The card goes back to its column as before.

### 2. Timeline sources

- `TIMELINE_KINDS` is now `comment, status, field, activity, review, blocker` (the filter accepts all six).
- `reviewSource` reads `reviews`: requested (who asked, whom), approved, changes requested; with time and comment. `blockerSource` reads `blockers`: one row is up to two entries, `blocker:<id>:raised` (who, why, and the blocking issue's key only if the viewer may open it) and `blocker:<id>:resolved` (who, note). Entries carry `decision`, `note`, `blockedBy` (all optional in the DTO).
- Exact paging: each source returns its newest `take` entries and its total. `blockerSource` merges its two streams (each sorted) before cutting to `take`, and its total counts both. The merged sort is the one `sortEntries` used for the whole timeline.
- No duplicates. What `activity_logs` records: `review.requested`, `review.approved`, `review.changes_requested`, `blocker.raised`, `blocker.resolved` (resource type `issue`). The activity source reads a whitelist (`ACTIONS`) that never held them; `LEFT_OUT_OF_ACTIVITY` now states the rule next to `issue.transitioned` and `activitySource` filters by it as well, so adding one by mistake does not duplicate an entry.
- Visibility is the issue's (`loadVisible`) plus the blocking-issue rule above. The web timeline has a "Show" filter (all, comments, status, reviews, blockers, field changes and other) and shows the note with a label ("Reason", "Note", "Comment"). Raising or resolving a blocker, or deciding a review, now also refreshes the timeline cache.

### 3. Issue pickers

- One component, `IssuePicker`, with its pure part in `issue-picker-model.ts`. It uses the existing issue list search (`GET /issues?q=&pageSize=8`: title or key, same `visibleTo`), not new search. Typing a whole key and pressing Enter opens it by key (`GET /issues/:ref`), so keys of moved issues still work (key aliases). Combobox semantics: Arrow keys, Enter, Escape, `aria-activedescendant`, a live status line for searching, no match and error (with "Try again").
- The raise-blocker form has an optional "Waiting on another issue" picker (an issue cannot pick itself). The daily update form uses the picker instead of the typed key box.
- The Phase 11A search endpoint was not used: it is a page-level search with its own ranking and kinds; the list search already gives title or key plus the visibility rule and one query.

### 4. Export CSV button state

- The list's search, "Open only" and quick filters (status, priority, assignee, label, overdue, hide subtasks, custom field filters) moved from `IssueList` state into the URL, using `useUrlParams` (extended to accept a list value for repeated `cf`). Parameter names are the API's: `q, category, priority, assignee, labelId, state, overdue, topLevel, cf`, next to the existing `filter`. Page and sort stay screen state.
- `state`: absent means open only (the old default, so old links behave as before); `state=all` turns Open only off; `state=closed` is accepted. A value the API would refuse is ignored when reading, so a hand-edited link cannot make the list or the export answer 422.
- One function, `issueQueryOf(filters, fixed, filterJson)` in `list-url-state.ts`, builds the shared parameters; `IssueList` adds paging and sorting, `ExportCsvButton` sends it as it is (`issueExportUrl` now takes it). The export API already accepts exactly these parameters (and refuses paging and sorting), so nothing changed on the server. A pure test checks that the export address has the same parameters and values as the list query for many URLs.
- Known limit: after a reload a custom-field chip shows the raw value instead of an option's label (the label is remembered only on the screen that added it).
- The button is mounted on the projects page and the workspace issues page only (not on "My issues", where the assignee is pinned), as before.

### Not checked

Type check, lint and the tests could not be run here (no dependencies installed, installs not allowed). Only a syntax check of the `.ts` files was run.

## Phase 12B-1: CSV export of issues

### What was built

- `GET /organizations/:orgId/exports/issues` streams the issues the caller may see as one CSV file, for the whole workspace or one project (`projectId`). No migration, no new table, no new package, no new environment variable.
- New module `modules/issue-export` (routes, controller, service, repository). The CSV writer is the audit export's `lib/csv.ts` (`csvRow` and `csvCell`); no second writer. The streaming pattern (headers first, batches, backpressure, destroy on failure) follows `audit.export.ts`.
- Web: a new component `features/issues/export-csv-button.tsx`, mounted with one added line (plus its import) in `issues/issues-screen.tsx` and in the Issues tab of `projects/[projectId]/project-screen.tsx`.

### Choices

- **Path.** `/exports/issues`, not `/issues/export`: the issues router has `/:issueRef`, which would take "export" for an issue reference, and the new route block has to be appended at the end of the organization routes.
- **Parameters.** `issueExportQuerySchema` is `issueListQuerySchema.pick(...).strict()`: the list's own filters (`q`, `projectId`, `statusId`, `category`, `typeId`, `priority`, `assignee`, `reporter`, `labelId`, `state`, `overdue`, `topLevel`, `parentId`, `epicId`, `cf`) with the same meaning, and no paging or sorting. Strict means a parameter the export does not apply (for example one added to the list later) answers 422 instead of being silently ignored, so a file is never wider than the filter the person set.
- **The where clause is duplicated, on purpose.** The list builds its filter inline in `issues.service.list`, which another branch is changing and this change must not edit. `issue-export.service.ts` (`whereFor`) repeats it using the shared pieces: `visibleTo` (so a private project's issues never leak), `mergedIntoId: null`, archived projects only when asked for by id, `customFields.filtersFor`, `parseIssueKey`. **When the 11A branch lands, replace `whereFor` with the list's builder (extract it from `issues.service.list`) and widen the pick.** A test pins today's behaviour.
- **Order and batches.** `(created_at, id)` ascending, keyset paging in batches of 1,000. `created_at` never changes, so an edit during the export cannot move a row across a batch boundary (no row dropped or repeated), and ties are broken by id. A row created after the export began is left out (`created_at <= start`), so the count taken first stays exact. Rows trashed, merged or moved mid-export simply drop out of later batches.
- **Cap.** 100,000 rows (`ISSUE_EXPORT_MAX_ROWS`, lowerable in tests through `exportLimits`). When more match, headers `X-Export-Truncated: true`, `X-Export-Rows`, `X-Export-Total`, and a last line in the file (`Export truncated: only the first N of M issues are included...`), like the audit export. A UTF-8 byte-order mark starts the file.
- **Failures.** Everything that can fail on input (unknown or private project, bad custom-field filter) is checked before the first byte, so it is an ordinary error response; the audit entry is written only after that. A failure after the headers destroys the connection, so a half file never looks complete.
- **Visibility.** Same as the list: not deleted, project visible to the caller. A `projectId` the caller cannot open is 404, like a project that does not exist. Viewers have `members.view` and so may export what they see; there is no new permission.
- **Emails.** The "Assignee email" column exists only for people who may manage members (`members.manage`: owner and admin). For everyone else the column is absent (not empty), and reporter and reviewer are names only for everyone.
- **Custom fields.** One column per live field that applies to what is exported, named like the field, taken from `customFields.list` / `listForProject` (so a field that applies only to private projects the caller cannot open gets no column, and its name is not in the file). A field named like a fixed column becomes "Name (custom field)". Values are the same labels the list shows (option labels, person names, Yes/No, ISO dates).
- **Description** is plain text. It is a text column today; if it ever holds a rich-text document it is flattened with `plainText`. Long descriptions are written in full (a spreadsheet may cut a cell at 32,767 characters; losing data silently in an export meant for leaving seemed worse).
- **Formula safety.** Every cell, header cells included, goes through `csvCell`: a cell starting with `=`, `+`, `-`, `@`, tab or carriage return gets a leading apostrophe. Side effect: a text that starts with `-` shows with the apostrophe. Estimate hours are never negative.
- **Rate limit.** `issueExport`, 5 an hour per person (`middleware/rate-limit.ts`), after validation and the permission check.
- **Audit.** `issues.exported` with `rows`, `total`, `truncated` and `filters` (the parameters that were set); never titles or other content. Written before streaming starts, like the audit export.
- **The web button exports the full set** (the workspace, or the project on a project page). The list's filters live inside `IssueList` state, which is the area another agent is editing, so they are not sent; the button says "List filters are not applied". The API accepts the filters, so a later change can pass them.

### Known gaps

- Type check, lint and the tests were not run when this was written (no dependencies installed in the build environment).
- A very large export holds one batch (1,000 rows plus their custom-field values) in memory at a time, not the whole file; its rate and the database load were not measured.
- Custom-field columns for the whole workspace include fields of archived projects.
- No scheduled or emailed export; it is a direct download.

### Merge-conflict risks

- `apps/api/src/modules/organizations/organizations.routes.ts`: one import and one `org.use('/exports/issues', ...)` block at the end.
- `apps/api/src/middleware/rate-limit.ts`: one limiter at the end of the list.
- `packages/shared/src/index.ts` and `organizations.ts` (`ACTIVITY_ACTIONS`): appended lines.
- `apps/web/.../issues/issues-screen.tsx` and `.../projects/[projectId]/project-screen.tsx`: one import and one `<ExportCsvButton />` line each.
- Phase 11A: `issueListQuerySchema` and the list filter. See "The where clause is duplicated" above; if the schema stops being a plain object, `issueExportQuerySchema.pick` must be rewritten.


## Phase 12B-2a: CSV import, first half (upload, map, preview)

Migration `20271301000000_import_jobs`. Nothing in this phase creates an issue, label, member or custom field. The second half (confirm and run) builds on the tables and on `validateImport`.

### What it is

A person who may import into a project (permission `import.manage`: owner and admin everywhere, a manager only in projects they own or manage) uploads a CSV file. The file goes to private storage under `orgs/<organizationId>/imports/<jobId>` (ids only, never the file name). The server reads it, keeps a small description of it on an `import_jobs` row, and the person maps columns to fields and runs a dry run (the "check"). The check validates every row and saves only a summary and a list of problem rows on the job.

### The table the next job builds on

`import_jobs`: `id`, `organization_id`, `project_id`, `created_by_id` (SET NULL), `status`, `revision`, `original_file_name`, `storage_key` (null once purged), `file_size`, `delimiter` (`comma`, `semicolon`, `tab`), `row_count`, `column_headers` (Json, array of strings), `sample_rows` (Json, first 5 rows, cells cut to 200 characters), `file_problems` (Json), `mapping` (Json), `options` (Json), `preview_summary` (Json), `preview_problems` (Json), `previewed_at`, `created_at`, `updated_at`, `expires_at`. The composite foreign key `(organization_id, project_id)` to `projects` cascades; `UNIQUE(organization_id, id)`. Columns beyond the list in the task: `revision`, `sample_rows`, `file_problems`, `preview_problems`.

- **Status is a plain string** (`VARCHAR(24)`), not a database enum, so the next job adds statuses with no migration that rewrites the table. This job uses `uploaded`, `mapped`, `previewed`, `expired` (`IMPORT_STATUSES` in `packages/shared/src/csv-import.ts`). `OPEN_STATUSES` in `csv-import.repository.ts` (`uploaded`, `mapped`, `previewed`) is the list of drafts that may still be changed, checked, deleted or purged. A new status the next job adds is outside that list, so none of this phase's updates, deletes or the purge touch it. The next job should move a draft into its first new status with a conditional update (`WHERE status = 'previewed' AND revision = ?`).
- **`revision`** starts at 1 and rises with every saved mapping (saving also clears the last check). A check only saves its result if the revision it started with is still current (`savePreview` is a conditional `updateMany`), so a check that lost a race with a new mapping saves nothing and the request answers 409 `IMPORT_CHANGED`. Two checks at once on the same revision write the same complete summary; a JSON column is written in one statement, so it is never half written. `preview_summary.revision` says which mapping it belongs to; confirm must refuse when it differs from `import_jobs.revision`.
- **Mapping** (`importMappingSchema`): fields are column numbers (0 is the first column), not header names, because headers can repeat (Jira repeats Labels) or be empty. `labels` is a list of columns. Custom fields are `{ name, column }` by field NAME, so a renamed or deleted field shows up as a problem. One column cannot feed two fields.
- **Options** (`importOptionsSchema`): `dateFormat` (`iso`, `dmy`, `mdy`, `ymd`, `dmon`), `labelSeparator`, `estimateUnit`, `createMissingLabels`, `existingParents`, `valueMaps` (the file's text to a type, status or priority name), `preset`.
- **Expiry**: `expires_at` is 24 hours after upload. A draft past it is refused with 410 `IMPORT_EXPIRED` even before the job has run. The job (`jobs/csv-import-purge.ts`, queue `csv-import-purge`, every 15 minutes) removes the stored file FIRST, then marks the row `expired` (clears `storage_key`, `sample_rows`, `file_problems`, the summary and the problems), then deletes expired rows older than 7 days. Removing a missing object is not an error and the status guard makes a second run a no-op.
- The next job must set `expires_at` itself when it confirms (a confirmed job must not be purged); the purge only looks at the open statuses.

### Files and limits

- Upload is `POST` with the raw file as the body (like attachments). `Content-Type` must be one of `text/csv`, `text/plain`, `text/tab-separated-values`, `application/csv`, `application/vnd.ms-excel`; the `filename` query parameter must end in `.csv`, `.tsv` or `.txt`; a declared `Content-Length` over 5 MB or equal to 0 is refused. All of that, and the permission and project checks, run BEFORE the body is read (middleware order in `csv-import.routes.ts`). The raw parser's own 5 MB limit covers a body with no length or a wrong one. The content type and the name are only claims; the bytes are judged afterwards.
- 5 MB, 5,000 data rows, 60 columns, 10,000 characters per cell. A person may keep 10 open drafts (409 `TOO_MANY_IMPORTS`).
- A refused file stores nothing: the bytes are judged and parsed BEFORE the object is put in storage, and a failed insert removes the object.
- Refusals (422 unless noted): `EMPTY_FILE`, `FILE_TOO_LARGE` (413), `FILE_UTF16`, `FILE_BINARY` (zip/xlsx, pdf, images and other signatures, any NUL byte, more than 0.1 percent other control bytes), `FILE_NOT_UTF8`, `FILE_EMPTY` (no header), `FILE_NO_ROWS`, `FILE_TOO_MANY_ROWS`, `FILE_TOO_MANY_COLUMNS`, `FILE_CELL_TOO_LONG`, `FILE_UNTERMINATED_QUOTE`, `UNSUPPORTED_FILE_TYPE` (415).

### The parser

Written for this job, no new package: `packages/shared/src/csv-parser.ts` is a character state machine over strings (no regular expressions at all, so none can run forever). The API decodes UTF-8 in 64 KB pieces (`apps/api/src/lib/csv-file.ts`, fatal decoding, so invalid UTF-8 is refused) and feeds them in. It emits one row at a time and stops the moment a limit is crossed. A 5 MB file is the most that is ever held; the upload keeps no rows (only the count and 5 sample rows), the check keeps the rows of one file (bounded by 5 MB).

A UTF-8 byte order mark is skipped. The delimiter is detected from the first lines outside quotes, or taken from the optional `delimiter` query parameter. LF, CRLF and a lone CR end a row; a line break inside quotes is kept (CRLF becomes LF); empty lines are skipped. A row with a different number of values than the header is reported, with its row number, as a file problem at upload and as an ERROR on that row at the check (its other columns are not trusted and not checked). A quote in the middle of an unquoted value, or text after a closing quote, is reported (once per row) and read literally. An empty header and a repeated header are reported as notes and are fine: columns are mapped by position.

Row numbers are as a spreadsheet shows them: the header is row 1, the first record is row 2. A row with a line break inside a cell is still one row.

### The check (dry run)

`validateImport` in `packages/shared/src/csv-import-validate.ts` is a pure function: rows, mapping, options and `ImportRefs` in; per-row results, problems and a summary out. The API gathers `ImportRefs` in a fixed number of queries however many rows there are (`csv-import.references.ts`): types, default-workflow statuses and transitions, the project's custom fields, members by email (chunks of 500), labels by name (chunks of 500), and existing parent issues. Every query carries `organization_id`, existing parents also the caller's issue visibility. It does not call the issue create service and writes nothing but the summary and the problem list on the job row, plus one audit row.

Result storage: `preview_summary` holds the counts (always exact). `preview_problems` holds at most 2,000 problem rows (all rows with errors first, then rows with only warnings, sorted by row number), at most 10 problems per row, `problemsTruncated` says when rows were left out. The problems endpoint pages 200 rows at a time and can filter errors or warnings.

Problems that belong to the mapping and not to one row (a custom field name that does not exist, a required custom field with no column, a column beyond the file's width, too many labels to create, `createMissingLabels` without permission) are listed once in `mappingProblems`, not once per row. A required custom field that IS mapped is checked per row.

Every message is written for the person: `Assignee "x" is not a member of this workspace`, `The title has 201 characters; the most allowed is 200`, `Parent id "99" does not exist in the file`, and so on (the exact texts are in `csv-import-validate.ts` and its tests).

Who sees whose email: an owner or admin (`members.manage`) gets specific messages (not a member, read-only, cannot see the private project). A manager gets one general message (`cannot be matched to a person who can work on this project`) for all three, so a check never confirms to a manager whether an email belongs to the workspace.

### Rules the import job must repeat

The import job must run `validateImport` again on the stored file with fresh `ImportRefs` immediately before creating anything, create nothing if there is any error or mapping error (`summary.canImport`), and apply these rules, which are the issue create rules as the preview reads them:

- Title 2 to 200 characters, one line, no control characters. Description at most 10,000 characters, no control characters, stored as plain text (the import job converts it to the rich-text format; the preview only checks it and never stores HTML).
- Type: the file's value (after `valueMaps.type`) by name, ignoring case and accents; empty means the first type by position. An epic cannot have a parent.
- Priority: `low`, `medium`, `high`, `urgent` (aliases such as Highest and Blocker in `PRIORITY_ALIASES`); empty means medium.
- Status: an issue is created only in Backlog or To Do. Any other status needs single valid transitions from To Do (`planStatus`, shortest path over `resolveMoves`, moves that need a reason are never used). With `reviewRequired`, Done needs an approval, so the issue stops one step earlier (`landsIn`). The preview reports this as a warning and the next job must not write a status the workflow would refuse. A parent that would be Done while a child is not is a warning (`STATUS_OPEN_CHILDREN`) unless the project allows Done with open children.
- Assignee and reporter: by email, must be a member of this workspace, their role must be able to create issues (`issues.create`), and they must be able to open the project. An empty reporter means the importer.
- Dates: in the chosen format; due date not before start date. Estimate: 0 to 1,000 hours, two decimals (minutes and seconds are converted and rounded to two decimals).
- Labels: at most 10 per issue, 40 characters each, matched by name ignoring case. Unknown labels are skipped with a warning unless `createMissingLabels` is on AND the importer has `labels.manage`; the workspace holds at most 200 labels.
- Custom fields: matched by name among the fields that apply to the project; values are checked by `parseCustomFieldValue`; a required field needs a value.
- Hierarchy: parents inside the file by row id, or an existing issue by key when `existingParents` is on (same project only). At most 3 levels, at most 50 children per parent (existing children count), no loops, rows are created parents first.

### Choices made

- Jira preset: Summary, Description, Issue Type, Status, Priority, Assignee, Reporter, Created (used as start date when there is no Start date column), Due Date, every Labels column, Original Estimate (seconds), Issue id as row id and Parent id as parent (when the column is called Parent, Issue key is the row id). Date format `dmon` (`31/Mar/25`), labels separated by a space. Jira's Story becomes Feature, Sub-task becomes Task, Open becomes Backlog, Closed and Resolved become Done, and so on (`valueMaps` in `csv-import-presets.ts`). Jira exports the assignee's display name unless the site exports emails, and a name is reported as "not an email address".
- `existingParents` is off by default: a key from another tool can by chance be the key of an unrelated issue here.
- Value maps have no editor in the web screen yet; presets fill them.
- The estimate unit applies to the mapped column only; a date in a custom field uses the same date format.
- Audit: `import.uploaded` and `import.previewed`, metadata is counts only. Deleting a draft and the purge are not audited (nothing was created).
- Rate limits: 20 uploads and 60 checks per person per hour.
- The storage helper had no way to read an object back. `ObjectStorage.get(key, maxBytes)` was added (a hard ceiling, refused while reading), and the fake storage in tests got the same method.

### What was not checked

- This was written without installed dependencies. See the final report for exactly what was type checked and run.
- The S3 `get` was not run against a real bucket.
- The web screen was not opened in a browser.

### Merge-conflict risks

- `organizations.routes.ts`: one import and one `org.use('/projects/:projectId/imports', ...)` block at the end. It is mounted after `/projects`; the projects router has no route under `/:projectId/imports`.
- `jobs/worker.ts`: one import and one registration line at the end of the job list.
- `rate-limit.ts` (two limiters at the end), `organizations.ts` (`ACTIVITY_ACTIONS`, two lines), `audit.service.ts` (`'import_job'` in the resource union), `permissions.ts` and its test (one entry each), `packages/shared/src/index.ts` (one block), `schema.prisma` (one model at the end and one relation line in `Project` and in `OrganizationMember`), `lib/storage.ts` (`get`), `tests/fake-storage.ts` (`get`).
- `projects/[projectId]/project-screen.tsx`: one link next to `<ExportCsvButton />`.

## Phase 12B-2b: CSV import, second half (confirm, run, resume, report)

Migration `20271901000000_import_run` (newest on main was `20271801000000_project_templates`).

### How it works

- **Statuses** (append-only in `IMPORT_STATUSES`): `queued`, `running`, `completed`, `completed_with_errors`, `failed`, `canceled`. A confirmed job is outside `OPEN_STATUSES`, so the 12B-2a draft purge never touches it; `loadJob` refuses draft endpoints for it (409 `IMPORT_ALREADY_CONFIRMED`) and does not apply the 24 hour draft expiry to it.
- **Confirm** is one conditional `UPDATE ... WHERE status='previewed' AND revision=? AND expires_at>now AND preview_summary IS NOT NULL` (`confirmJob`). The loser of two simultaneous confirmations matches no row and gets 409. The service also checks the check's `revision` and `canImport` first for clear messages. `confirmed_by_id` records who confirmed; the run acts as them.
- **Worker** (`csv-import.run.ts`, registered by `jobs/csv-import-run.ts`): `runImport` claims with a conditional update (`queued`, or `running` with a heartbeat older than 10 minutes, compare-and-set on `claim_token`). It reads and parses the stored file with no transaction open, seeds one `import_rows` row per file row, then loops in batches of 250: guard (project exists and is not archived, importer is a member, still has `import.manage`, can open the project), fresh `gatherRefs`, `validateImport`, rows in order parents first, one transaction per row, one progress write per batch (exact counts read back with `groupBy`). A cancel request, a lost claim and the heartbeat are checked between rows.
- **Preview rules are not copied.** The import runs the SAME pure function `validateImport` (`packages/shared`) with fresh `ImportRefs` from the same `gatherRefs`, so every preview rule is checked again by the same code. Nothing was moved to a new shared module. Row errors found at run time fail that row only; mapping-level errors (a field was deleted, a required field has no column) fail the job before more rows are written.
- **Row transaction**: take the row lock with `UPDATE import_rows ... WHERE state='pending'` (0 rows = someone else did it, roll back), `createIssueWithin`, set the file's reporter, save the row as `created` with the issue id. A row with an issue id is never created again. `createIssueWithin` was not edited.
- **Reporter**: `createIssueWithin` makes `actor.memberId` the reporter and also the actor of the assignment event. The importer is the actor (history, audit, event), and the file's reporter is applied with one `UPDATE issues SET reporter_id` in the same transaction. Follow-up for the next person: give `createIssueWithin` an optional `reporterId`.
- **Labels**: `ensureLabel` looks up by name (case and accent insensitive, as the column collation), and only if the option is on and the importer has `labels.manage` calls `labels.service.create` (limit and audit as ever). A cache makes it once per job.
- **Description**: issue descriptions in this repo are a plain `TEXT` column (rich text exists only for comments), so the import stores plain text exactly as a normal create does. It does not store a rich-text document: that would show as JSON. It never stores HTML as markup; the screen renders it as text.
- **Status walking**: the issue is created in the plan's starting status (`planStatus`, the preview's own function). The remaining steps are saved on the row (`walk_remaining`) and walked after the commit with `loadForEdit` and `applyTransition`, one step at a time, popping each step. A refused step keeps the issue where it is and adds a warning. A crash between creation and walking is finished on resume.
- **Resume**: a `running` job whose heartbeat is older than 10 minutes is claimed by another worker (`claimStale`). It skips rows that are not `pending`, finishes any `walk_remaining`, and continues. The sweep (every minute) queues stuck jobs again. A worker that lost its claim stops at the next row.
- **Report**: built from `import_rows` and the file with `csvRow` (formula safe, as in 12B-1), stored at `orgs/<org>/import-reports/<job id>`, served through a 5 minute signed link. `purgeImportResults` (hourly, same file as the run job) removes the upload and the report 7 days after the end, clears row details that may quote the file and sets `purged_at`. Idempotent.
- **Notification**: new kind `import` (appended at the end of `NOTIFICATION_KINDS`, with its label, hint, default channels and summary), outbox type `import.finished`, one handler line in `notifications.handlers.ts`.

### The preview allows, the import refuses

- A file whose mapping, people, labels, fields or statuses changed after the check: the changed rows fail (or the job fails if the mapping no longer fits).
- A project archived, an importer who lost `import.manage`, membership or sight of the project: the job fails.
- The preview does not check the child limit of an existing parent against children this import created; the run subtracts those so they are not counted twice.

### Not checked

Written without installed dependencies: type check, lint, migrations and tests were not run. The web screen was not opened in a browser.
