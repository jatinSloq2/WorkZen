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

## Phase 12C: live bell and storage sweep (gaps job 2)

### Live bell (web)

The server already pushes `notification:new` and `notification:unread` to a per-person room (Phase 8B). The web app now holds the socket that listens.

- **Where:** `apps/web/src/features/realtime/`. `LiveNotifications` (mounted once in `app-shell.tsx`) holds one Socket.IO connection per tab while a person is signed in (`useMe()` has a user) and closes it on sign-out or when there is no session. Pure rules are in `socket-logic.ts` (reconnect delay, connection state machine, polling plan, address, push parsing); the reconnect loop is `socket-manager.ts`, which takes its socket and timers as arguments so it is tested with fakes; `socket-status.ts` is a tiny store so the bell can read the state.
- **On a push:** the unread count is written into the existing `unreadKey` query, and the inbox queries are invalidated (as marking read already does). The notification inside a `notification:new` push is deliberately not read, so no issue title or other text from a push is ever held in client state; only the organization id and the count are used.
- **Reconnecting:** waits 1 s, 2 s, 4 s ... up to 30 s, half fixed and half random (so tabs do not return together). It starts over after a successful connection, and reconnects at once when the browser comes back online. After the 3rd failure in a row, and every 3rd after, it re-checks the session (`me`); a refused socket is most often a signed-out browser, and a `null` session stops it.
- **Polling:** `useUnreadCount` keeps the one-minute poll and the refresh on refocus, but turns both off while the socket is connected (`pollingPlan`). When it disconnects they resume at once; when it connects, the unread counts are fetched once to catch up on anything missed.
- **Websocket only, on purpose.** The API accepts a connection only when the browser's `Origin` equals `WEB_ORIGIN` (it is normalised to an origin, so a trailing slash is fine). A browser sends `Origin` on a websocket handshake but leaves it out of a same-origin plain GET, which is what long polling would be, so polling transport would be refused. The server was not changed.
- **Address:** `NEXT_PUBLIC_SOCKET_URL` (development: `http://localhost:4000`), or the page's own origin when it is empty (production behind a proxy that sends `/socket.io` to the API, with `Upgrade` headers passed). The browser sends the session cookie because it is host-scoped, not port-scoped, so the cookie set for `localhost:3000` is also sent to `localhost:4000`. The page must be opened at exactly the `WEB_ORIGIN` address (`localhost` and `127.0.0.1` are different origins); otherwise the socket is refused and the bell polls, which is the designed fallback.
- **Not changed, for the record:** the server does not close a socket when its session is revoked elsewhere; that browser keeps receiving counts for its person until the connection drops. The pushes carry only what that person may see, so nothing leaks, but a stricter design would re-check the session on a timer.

### Storage sweep (worker)

Attachment files are never deleted when an attachment is removed: the row is soft deleted, and a merge makes copies of rows that share one stored file. `jobs/storage-sweep.ts` (own queue `storage-sweep`, daily, registered by one line at the end of the worker's job list) calls `sweepAttachmentObjects` (`modules/attachments/attachments.sweep.ts`).

- **Only attachment keys are ever deleted:** keys that match `orgs/<org>/issues/<issue>/<id>` exactly (`ATTACHMENT_KEY`). Workspace export files (`.../exports/...`) and CSV import files (`.../imports/...`), which have their own purge jobs, and anything else in the bucket never match.
- **Pass 1, always on:** a key whose rows are ALL removed, in every organization (no live attachment anywhere uses it), and whose newest removal is older than the grace period, `STORAGE_SWEEP_GRACE_DAYS` (default 7, minimum 1). The task said "no row, deleted or not"; a removed row stays forever, so that rule would never free anything and could not have a "newest row". It is read as "no live row", which is what "a file another row still uses" means. After the file is deleted its rows get the key `swept:<old key>`: nothing points at a missing file, the next run does not see them, and the job is idempotent and bounded.
- **Pass 2, off by default (`STORAGE_SWEEP_UNREFERENCED=true` to enable):** a file with no row at all, in any state, in any organization, last written before the grace period (for example the files of an issue purged from the trash, whose rows were deleted with it). It lists the bucket under `orgs/` (`lib/storage-list.ts`, its own file, 1000 keys per page, at most 200 pages per run). It is off because a bucket shared with another environment would look full of files with no row here; turn it on only when this database is the only one using the bucket.
- **Batching:** pass 1 reads 200 rows at a time by id and uses two queries per batch (which keys a live row still uses, and the newest removal per key), never one per row. A failure to delete one file counts as failed, leaves its rows alone and is retried next run; it never stops the rest.
- **Logging:** counts only (`checked`, `deleted`, `kept`, `failed`, `unreferencedDeleted`, `unreferencedFailed`).
- **Storage helper:** `lib/storage.ts` is untouched; the sweep uses its `remove`. Listing is the only new capability and lives in `lib/storage-list.ts`.

### Known gaps

- Pass 2 cannot tell a file from another environment sharing the bucket from an orphan; that is why it is opt-in.
- A file that is soft deleted but whose rows all have recent removal dates stays until the grace period has passed, by design.
- Live updates reach the bell only. Nothing else in the app listens to the socket.
- Typecheck, lint and tests could not be run here (no dependencies installed).

### Commands to run

```
pnpm install                                # adds socket.io-client to @work/web
pnpm --filter @work/api exec prisma generate
pnpm -r typecheck
pnpm lint
pnpm --filter @work/web test
pnpm --filter @work/api exec vitest run tests/storage-sweep.test.ts tests/attachments.test.ts
```

New environment: `STORAGE_SWEEP_GRACE_DAYS` (API, default 7), `STORAGE_SWEEP_UNREFERENCED` (API, default false), `NEXT_PUBLIC_SOCKET_URL` (web). No migration.
