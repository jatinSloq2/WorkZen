# Changelog

## Speed and security pass

- Webhook and Slack delivery cost little when idle (now within 20 seconds). Warmer database
  connections. A limit on chat search, stronger web headers. See `docs/security-review.md`.

## Review fixes

- Rate limits count each visitor, not the web proxy (needs `PROXY_SHARED_SECRET` in web and API).
- Google sign-in has its own limit. Pull request links must be https. Faster unread check.

## Help, getting started, calendar drag and timeline

- Help in the left menu and on every page, a first-run list on Overview, drag to change a due
  date, and a project timeline. No migration or new variables.

## Help for users

- One guide for each menu item, searchable, shown by role. Server setup moved to
  `docs/server-setup-integrations.md`.

## Calendar month view

- A Calendar page with due dates, holidays and time off. No migration or new variables.

## Help guides

- Guides for chat and each integration, opened from the help button and integration pages.
- After connecting GitHub or Slack you return to that integration. No migration or variables.

## Integrations I5: Slack, and two fixes

- A channel per project for blockers, reviews, finished work and assignments.
- Fixed: the Google settings were declared twice. Google sign-in is no longer listed under
  Integrations.
- Migration `20273901000000_slack`. New variables `SLACK_CLIENT_ID`, `SLACK_CLIENT_SECRET`.

## Chat finishing, small gaps and Google sign-in (C4, I6)

- Message search, keyboard shortcuts, accessibility fixes, an opt-in daily unread email.
- Typing indicator, "Read by", chat notifications clear on opening, pull request marker on cards.
- Sign in and sign up with Google; two-factor is unchanged.
- Migration `20273801000000_chat_digest_google`. New variables: `GOOGLE_CLIENT_ID`,
  `GOOGLE_CLIENT_SECRET`.

## Integrations I4: GitHub link

- Connect a GitHub App, link repositories to projects, and see branches and pull requests on issues.
- Migration `20273701000000_github`. New variables: the six `GITHUB_*` in `.env.example`.

## Chat C3: mentions, notifications, reactions, files and issue cards

- @mention people who can read the conversation; notifications for direct messages, mentions
  and replies (in app by default, email optional, never with message text).
- Reactions, one file per message with the attachment type and size checks, and issue cards.
- Migration `20273601000000_chat_mentions_files_reactions`. No new packages or variables.

## Chat: rich text, message status and last seen

- The rich text editor is back in chat; the background pattern is gone.
- Sent, delivered and read ticks, and online or last seen in direct chats.
- Migration `20273501000000_chat_receipts`. This replaces the earlier "no read receipts" choice.

## Chat: live messages and layout

- A new, edited or deleted message now arrives with its live event, so screens no longer refetch.
- Chat layout: framed panes, search, sections, a home panel and a members panel on wide screens.
- No new migrations, packages or variables. Deploy the API and web app together.

## Team chat UI1: chat that works like a messaging app

- Bubbles, date separators, unread divider, "new messages" button and a plain message box, on
  desktop and phone.
- Quoted replies replace threads. Older replies show in the main list.
- Sending shows at once, with Retry when it fails, and never posts twice.
- The replies endpoint is removed. No migration, new variables or packages.

## Team chat phase C2: channels and threads

- Project, public and private channels, and threads.
- People who leave a team keep its history read only; deleting a team keeps its chat.
- Owners and admins can open every team chat and public channel.
- Chat loads from the server first and makes far fewer requests.
- Live updates for chat and notifications use Server-Sent Events, which work with web and API on
  different domains. Socket.IO and both its packages are removed.
- Deleting a message now has the same 15-minute limit as editing.
- Migration `20273401000000_chat_channels_threads`. No new variables or packages.

## Team chat phase C1: team chat and direct messages

- A chat for every team, following team membership, and direct messages between two people.
- Unread badge, mute, edit within 15 minutes, delete, live updates with polling as a fallback.
- Migration `20273301000000_team_chat`. No new variables or packages.

## Integrations phase I3: calendar feeds

- Secret iCal links for due dates, time off and holidays, with their screen.
- Migration `20273201000000_calendar_feeds`. No new variables or packages.

## Integrations phase I2: outgoing webhooks

- Signed webhooks with retries, a delivery log and internal-address protection, plus their screens.
- Migration `20273101000000_webhooks`. No new variables or packages.

## Integrations phase I0: foundation, and wiring for the I1 public API

- Added the missing database models, routes and audit actions, and the Integrations screen.
- New required production variable: `INTEGRATION_ENCRYPTION_KEY`.
- Details and next steps: `docs/integrations-progress.md`.

## Phase 7, parts 2 to 5: board, quick create and shortcuts, command palette, dark mode

- **Review and testing default to OFF until Phase 9** (migration `20261220000100_stages_default_off`; existing projects were switched off too). Nothing can write an approval before Phase 9, so Done would be unreachable. Phase 9 flips both defaults back to true. The `reviews` table is the one approval record; Phase 9 extends it.
- **Kanban board** (project page, Board tab): a column per status from `GET /projects/:id/workflow`; native drag and drop (no new dependency); optimistic move, and when the server refuses, the card goes back and the reason is shown; filters for assignee, priority, label, epic, custom fields and text; swimlanes by assignee or epic; bulk select with the existing bulk bar; cards for epics are not drawn (epics are filters and lanes). Loads up to 500 issues and says so when it shows fewer.
- **Without a mouse:** arrow keys between cards, Enter opens, S changes status through the palette, A assigns to you, X selects, Alt+Left/Right moves the card, and every card has a Move menu for touch and screen readers.
- **One reason dialog** for the issue page status picker, the board, the palette and bulk status change. `REASON_REQUIRED` opens it and retries with the reason; cancelling changes nothing. Bulk asks once for all issues that need one.
- **Quick create** at the top of the Backlog and To Do columns (a new issue can only start there). Enter adds and keeps the field open.
- **Shortcuts**: C create, / search, ? help dialog, Ctrl/Cmd+K palette. They do not fire while typing or while a dialog or menu is open.
- **Command palette**: jump to an issue or project (the server returns only what the person may see), create an issue, change status of the open issue (only moves the project allows), switch workspace, theme. Pages and actions are offered by role.
- **Dark mode**: the design tokens already existed; the theme now follows the system by default, with Dark, Light and System in the account menu and the palette.
- **API**: issue summaries carry `epic` (the parent or grandparent epic); the issue list takes `epicId` (everything under an epic at any depth).

## Phase 7, part 1: workflow rules and status history

- **Rules are data.** New `workflow_transitions` table: one row per allowed move, with `requires_reason` for moves back. Every workspace is seeded with the default moves (migration for existing ones, `seedIssueDefaults` for new ones). A missing row is a refused move.
- **One transition path.** `applyTransition` now checks, in order: the move exists and the stage is not turned off, a reason where one is needed, the blocker hook, the review approval for Done, then the Phase 6 rules (open children, required custom fields). It updates the issue, writes `issue_status_history`, the activity entry and an `outbox_events` row in ONE transaction. The move only applies if the issue is still in the status the request saw (`ISSUE_CHANGED` 409 otherwise).
- **History.** `issue_status_history` (who, when, why, from, to). Written on create and clone too, and backfilled for existing issues. `GET /issues/:ref/history`.
- **Review and testing switches.** `projects.review_required` and `projects.testing_required` (on at first; switched to off by the next migration, see parts 2 to 5). Owners and admins change them in the project settings. A skipped stage cannot be entered and work bridges over it. When review is required, Done needs an approval.
- **Approval record.** Minimal `reviews` table. Phase 7 only reads it: an approval counts until the work goes back to In Progress. Phase 9 adds the screens that write it.
- **Blockers.** `hasOpenBlocker` in `workflows.hooks.ts` answers false until the Phase 9 `blockers` table exists. Move forward only; moving back is always allowed.
- **Notifications.** Transactional outbox: the event row commits with the change, the API queues it after the commit, and a one-minute worker sweep finds any that were missed. Phase 7 only marks them processed; Phase 8 builds the notifications.
- **Overdue** moved to `isOverdue` in the shared package (same rule: due date in the workspace time zone, never changes status), so it can be unit tested.
- New endpoints: `GET /projects/:projectId/workflow` (columns, allowed moves, switches for the board), `GET /issues/:ref/history`. `POST /issues/:ref/transition` and the bulk status action accept `reason`.
- Migration `20261220000000_workflow_rules`.
- Choices: every project uses the workspace workflow until the Phase 19 builder (the switches are per project); Done can be reopened to In Progress with a reason; Testing failing back also needs a reason.

## Phase 6, parts 3 to 5: bulk actions, clone/move/merge, trash

- **Bulk.** Tick issues in the list and change status, assignee, priority, labels or due date, move them, or send them to the trash. Up to 200 issues per request; each issue is checked on its own (visibility, `issues.bulk` scope, the normal rules) and the answer lists done, refused or failed per issue. Status changes use the same `applyTransition` as a single change.
- **Clone.** New number in the same project; copies fields, labels and custom values, optionally the children (up to 100).
- **Move.** Top-level issues move with their children, get new keys, and the old keys keep working through `issue_key_aliases` (the issue page redirects). Private targets are checked against the people on the issues.
- **Merge.** The target survives and gets the links the caller can see; the source is read-only with a link and disappears from lists and progress. Comments and attachments will be copied when they exist (Phase 8).
- **Trash.** Delete is now a soft delete of the whole subtree with `deleted_by`. New Trash screen, restore with number, links and children intact, and a daily worker job that purges after 30 days.
- New migration `20261219000000_issue_bulk_move_merge_trash`. New activity actions `issue.cloned|moved|merged|restored|purged`.
- Choices: merge works inside one project; a child cannot move alone; the trash shows only what the viewer could restore.

## Phase 6, part 2: custom fields

- Custom fields of eight types (text, number, date, single select, multi select, checkbox, person, link), for the whole workspace or chosen projects. Only owners and admins manage them (Settings > Custom fields).
- Fields appear on the issue form, a Fields card on the issue page, optional list columns (remembered per browser) and a field filter on the issue list (`cf` query parameter).
- Required fields are enforced on create, when clearing one, and on every status change.
- Deleting a field hides it and keeps its values; an admin can purge it for good. Removing a select option clears it from issues.
- Values live in typed columns, unique per (issue, field); all new tables carry `organization_id` with composite foreign keys.
- New migration `20261218000000_custom_fields`. New activity actions `custom_field.created|updated|deleted|purged`.
- The sidebar no longer marks Settings active on the Custom fields page.
- Person filters in the list only offer "no one" for now; the API accepts a member id.

## Phase 6, part 1: epics and hierarchy

- Epic issue type (every workspace gets it; the migration backfills existing ones). Issues now nest epic > story or task > subtask, at most three levels, enforced by the server on create and when re-parenting (`parentId` on `PATCH /issues/:id`). Loops, a second epic level and cross-project parents are refused.
- Progress is the share of an issue's direct children in a Done status. Calculated on read, never stored. Shown on the epic, in lists and on each child row.
- A parent cannot be Done while it has open children, unless an owner or admin allows it for the project (Settings tab).
- New minimal `POST /issues/:id/transition` and a status picker on the issue page. Any status can reach any other for now; Phase 7 adds the rules. One service function (`applyTransition`) will serve single and bulk changes.
- Permissions `custom_fields.manage`, `issues.bulk` and `issues.restore` added to the shared list (routes follow in later parts).
- Replaced the Phase 5 test that refused a subtask of a subtask: the limit is now three levels.

## Phase 5: issues

- Issues with a project-scoped number (`WZ-12`) that two simultaneous creations can never share, checked by a parallel test. Types (Task, Bug, Feature, Improvement), priority, assignee, reviewer, start and due dates, hour estimate, description and labels.
- Default workflow and statuses (Backlog, To Do, In Progress, In Review, Testing, Done) stored as data; new issues start in Backlog or To Do. Existing workspaces are backfilled by the migration.
- Assignment follows the plan: owners and admins anyone, managers within their projects, team leads within their teams, employees themselves. Assignees and reviewers must be able to see the project.
- Subtasks (one level), related and blocking links (loops refused), soft delete.
- Issues inherit project visibility through one shared filter; private projects' issues return 404 to non-members, including through links.
- Labels: create, rename, recolour, delete.
- Screens: Issues, My issues, issue detail, an Issues tab on each project, real issue progress on the project overview, and My work on the workspace overview.
- Project cards and detail now report issue counts.
- The activity log records issue and label changes, including every assignment (from and to).
- Not in this phase: status changes and the board (Phase 6), comments and attachments (Phase 7), the real blocked flag (Phase 8).
- 43 new API tests, including database-level tenant checks. Docs updated.

## Phase 4: projects

- Projects with a unique, permanent key, owner, optional manager, status, priority, dates and description. Created by owners, admins and managers; a manager edits and archives only projects they run.
- Public or private visibility. Private projects are visible to their owner, manager, members, assigned teams, and workspace owners and admins; everyone else gets 404. One shared rule (`visibleProjects`) for every present and future query.
- Direct members and assigned teams. Team membership follows the team as it changes.
- Milestones with due dates, completion and overdue flags, shown with a progress bar.
- Archive and restore; archived projects are read-only and leave the default list.
- Nobody who owns or manages a live project can be removed or moved to a role that cannot run projects.
- Projects list and project pages (Overview, Members, Settings); the workspace overview shows project counts and recent projects, respecting visibility.
- Tenant integrity enforced by composite foreign keys, with tests that write straight to the database. 22 new API tests.
- Docs updated.

## UI pass: shadcn/ui components and scrollbars

- Native `<select>` replaced by the shadcn/ui `Select` (Radix) in every screen, through `SelectField`. Time zones use a searchable `Combobox`.
- The native date input in the capacity card is now a `DatePicker` (calendar in a popover).
- Descriptions use `Textarea`. Confirmations use `AlertDialog`. Avatar uses Radix Avatar and can show a picture later. `DataTable` is built on shadcn `Table` primitives.
- One custom scrollbar for the whole app (global styles plus `ScrollArea` for panels): sidebar, command palette, member picker and wide tables.
- New dependencies in `apps/web`: `@radix-ui/react-select`, `@radix-ui/react-scroll-area`, `@radix-ui/react-alert-dialog`, `@radix-ui/react-avatar`, `react-day-picker` (v9). Run `pnpm install` after unzipping.

## Phase 3: teams and people

- Departments, teams and team membership. A person can be in several teams; a team can have several leads (at most 5).
- A team lead runs only the teams they lead: description and ordinary members, nothing else. Owners and admins do the rest. Losing the lead-capable role ends leadership at once.
- Employee profiles: designation, skills, department and reporting manager (loops refused). People edit their own designation and skills.
- Weekly capacity with effective dates and scheduled changes, set by owners, admins and a team's lead.
- People directory with search and filters by team, department and skill; person pages; Teams page with Departments tab.
- Tenant integrity enforced by composite foreign keys, with tests that go around the API to prove it.
- Permission matrix extended and tested; activity log covers every new action; overview shows team counts.
- Docs updated.

## Phase 2: organizations and permissions

- Workspaces: create, switch, settings (name, time zone), overview.
- Members: list with search, filter, sort and paging; change role; remove; leave; transfer ownership.
- Invitations: invite, resend, revoke, preview, accept. Single use, 7 days, bound to the invited email.
- Roles and permission matrix in `@work/shared`, enforced by the API, tested against the plan.
- Activity log written in the same transaction as each change, with a screen for owners and admins.
- Tenant isolation tests: every organization route refuses the other tenant.
- Workzen design system applied: tokens, dark and light themes, bento overview, sidebar shell, command palette, new component set.
- Documentation in `docs/`.

## Phase 0 and 1

Monorepo, Docker services, CI, accounts, sessions, email verification, password reset.
