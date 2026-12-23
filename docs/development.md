# Development

## Requirements

Node 22, pnpm 9, Docker.

## First run

```bash
pnpm install
pnpm db:migrate   # first time only, see "Migrations" below
pnpm dev          # MySQL, Redis, Mailpit, then API + worker + web
```

| Service | URL                                            |
| ------- | ---------------------------------------------- |
| Web     | http://localhost:3000                          |
| API     | http://localhost:4000/api/v1/health            |
| MySQL   | localhost:3307 (not 3306, see Troubleshooting) |
| Mailpit | http://localhost:8025 (all emails land here)   |

`pnpm dev` creates `.env` and `apps/web/.env.local` from the examples on first run.

## Commands

| Command                        | What it does                                                  |
| ------------------------------ | ------------------------------------------------------------- |
| `pnpm test`                    | API, shared and web tests. API tests use `work_platform_test` |
| `pnpm lint` / `typecheck`      | The checks CI runs                                            |
| `pnpm format` / `format:check` | Prettier                                                      |
| `pnpm db:migrate`              | Create and apply a migration after editing `schema.prisma`    |
| `pnpm db:deploy`               | Apply existing migrations                                     |
| `pnpm services:up` / `down`    | Start or stop the Docker services                             |

## Try Phase 2 by hand

1. Register at `/register`, open the confirmation email in Mailpit, confirm, sign in.
2. Create a workspace. You are its owner.
3. Members, Invite a member. The invitation email is in Mailpit.
4. Open the link in a private window, register with the invited address, confirm, then open the link again to accept.
5. As owner: change the new member's role, transfer ownership, check the Activity log.

## Try Phase 3 by hand

1. Invite two people as Team lead and Employee (see above) and accept both invitations.
2. As owner: Teams, Departments tab, create a department. Create a team in it, then Add people and make the team lead a lead.
3. As the team lead: open that team, add the employee, try to rename it (refused), try another team (refused).
4. People: open the employee, Edit profile, add a designation and skills. As admin set the department and reporting manager.
5. As the team lead set the employee's weekly capacity; add a future-dated entry and see it as Scheduled.

## Try Phase 4 by hand

1. As owner or manager: Projects, New project. Type a name and watch the key follow it.
2. Open the project. Add two milestones, tick one off, give the other a past date and see Overdue.
3. Members tab: add a person and a team. Settings tab: make the project private.
4. Sign in as an Employee who is not in it: the project is gone from the list, and opening its link says it does not exist.
5. Add that Employee (or their team) to the project: it appears for them. Remove them: it disappears again.
6. Archive the project: it leaves the list, Archived shows it, and it cannot be edited until restored.

## Try Phase 5 by hand

1. In a project, open the Issues tab and create an issue: it is numbered `KEY-1`. Create more and watch the numbers climb.
2. Open an issue: change priority, dates and estimate, add labels, and add a subtask and a link by key.
3. As an Employee, try to assign someone else (refused) and then yourself.
4. In a private project, confirm a non-member gets "does not exist" for its issues, and that a link to one is hidden for them.
5. Issues > Manage labels: rename, recolour and delete a label. Filter the list by label and by Hide subtasks.

## Try Phase 6 by hand (Issue upgrades)

### 6A: Epics and hierarchy
1. Create an issue with type "Epic" (icon `epic`). Verify it cannot have a parent.
2. Create child issues under the epic: stories and tasks. Add subtasks to a story.
4. Verify hierarchy depth limit (max 3 levels). Try to create a fourth level — should fail with `HIERARCHY_TOO_DEEP`.
5. Try to make an epic a child of another issue — should fail with `EPIC_CANNOT_HAVE_PARENT`.
6. Check that child issues inherit the parent's project. Verify `progress` is calculated on read (total/done/percent of direct children in Done status).
7. Open project settings and toggle "Allow done with open children" (owner/admin only).

### 6B: Custom fields
1. As owner/admin: open Custom fields, create fields of each type (text, number, date, single_select, multi_select, checkbox, person, link). Set scope to organization or specific projects.
2. Create an issue and fill custom fields. Verify required fields are enforced on create and on status transition.
3. Filter issues by custom field values (text contains, number/date ranges, checkbox true/false, person id/none, select options).

### 6C: Bulk actions
1. Select multiple issues and apply bulk status change, assignee, priority, labels, due date, move project, or delete (to trash).
2. Verify each issue is checked against `issues.bulk` scope and individual rules. Check bulk response format with done/refused/failed summary.

### 6D: Clone, move, merge
1. Clone an issue (with/without children, up to 100). Verify new number, same project, copied fields/labels/custom values.
2. Move a top-level issue to another project (children move with it). Verify old key aliases work (`GET /issues/OLD-5`).
3. Merge two issues in same project. Verify target survives, source becomes read-only with `mergedInto`, leaves lists and progress.

### 6E: Trash
1. Delete an issue — verify it moves to trash (soft delete with `deleted_at`, `deleted_by_id`).
2. Open Trash view: see deleted roots with `deletedBy`, `childCount`, `daysLeft`.
3. Restore an issue and its children. Verify `PARENT_IN_TRASH` blocks restore while parent is still trashed.
4. Verify purge job deletes issues in trash > 30 days (logs `issue.purged`).

## Tests

- **API** (`apps/api/tests`): run against a real database with the email queue replaced by an in-memory mailbox (`fake-queues.ts`), so tests read tokens out of "sent" emails. Files share one database and run one at a time.
  - `auth.test.ts`: Phase 1.
  - `organizations.test.ts`, `members.test.ts`, `invitations.test.ts`: Phase 2 rules.
  - `isolation.test.ts`: the Phase 2 "done when". Two tenants; every organization route called by the other tenant must answer 404 and change nothing.
- **Shared** (`packages/shared`): the permission matrix is tested row by row against `project.md` section 3.
- **Web**: unit tests for the API client. There are no component or browser tests yet.

Add a test for every permission you add, including the refusal.

## Migrations

Edit `apps/api/prisma/schema.prisma`, then `pnpm db:migrate`. Commit the generated folder.

Phase 0 to 5 migrations (the latest is `20261216000000_issues`) were written by hand because the authoring environment could not download Prisma's engines. After the first `pnpm db:migrate`:

- "Already in sync": nothing to do.
- It offers a new migration: the hand-written SQL differs slightly from what Prisma would generate (index or constraint names, mostly). Accept it and commit it.

Long index names: MySQL limits identifiers to 64 characters. Give long indexes an explicit `map:` name, as `activity_logs_org_resource_idx` does.

## Adding a feature

1. Table(s) in `schema.prisma` with `organization_id`, and a migration.
2. Permission(s) in `packages/shared/src/permissions.ts` and a row in its test.
3. Zod schemas and DTO types in `packages/shared`.
4. Module in `apps/api/src/modules/<name>`: `routes`, `controller`, `service`, `repository`.
5. Mount under `/organizations/:orgId` in `organizations.routes.ts`, so it inherits authentication and the tenant gate.
6. Write an activity-log entry for important actions, inside the same transaction.
7. Add the routes to the table in `isolation.test.ts`.
8. Screens: use the components in `docs/design-system.md`. Include loading, empty and error states.
9. Flip `enabled: true` for its item in `features/navigation/nav.ts`.
10. Update `api.md`, `permissions.md` and `database.md`.

## A feature is done when

Per project plan v2, section "Done-when criteria per phase":

### Phases 1-5 (already implemented)
- [ ] Migration, validation and permission checks exist
- [ ] API and screens work, including loading, empty and error states
- [ ] Important actions are logged and notified
- [ ] Tests pass, including cross-organization access
- [ ] It is documented, deployed and checked

### Phase 6 (Issue upgrades)
- [ ] 6A: Hierarchy depth ≤3, epics top-level, progress on read, project setting for allow-done-with-open-children
- [ ] 6B: All 8 field types, org/project scope, required on create/transition, filter cf=, 50 field/option limits
- [ ] 6C: Bulk status/assignee/priority/labels/due/move/delete; 200 issues max; per-issue scope check; done/refused/failed summary
- [ ] 6D: Clone ≤100 with children; move top-level with children, key aliases; merge same project, source read-only
- [ ] 6E: Soft delete to trash, 30-day TTL, restore with children, purge job daily, PARENT_IN_TRASH blocked

### Phase 7 (Workflow, Kanban, command palette)
- [ ] 7A: Statuses (ordered, category, icon, color, wip), moves (from→to), review/testing switches; board columns = statuses; move issues with server validation; 409 codes for skipped/blocked/approval/open-children
- [ ] 7B: Board drag-drop persists moves; list view grouped by status; command palette ⌘K opens, searches issues/commands
- [ ] 7C: Bulk status from board; transition reason required when configured; history tab on issue

### Phase 8A (Comments, reactions, attachments)
- [ ] Comments with edit/delete own, moderate (owner/admin/project); reactions emoji picker; attachments upload (50MB, 10/issue), virus scan stub, moderation
- [ ] Permissions: comments.create/moderate, reactions.create, attachments.upload/moderate

### Phase 8B (Notifications, in-app, email, socket)
- [ ] Inbox with read/unread, preferences per kind (in-app/email), quiet hours, digest (off/daily/weekly), unsubscribe link
- [ ] Socket.IO push: notification:new, notification:unread; re-check access on push; web polls unread count
- [ ] Outbox pattern for notification delivery, worker sends email via Mailpit

### Phase 9 (Accountability & time)
- [ ] 9A: Reviews request/submit/decide (approve/changes), comment required for changes, work.approve scope, allowSelfApproval project setting
- [ ] 9B: Blockers raise/resolve with optional blocking issue, summary grouped by project/person
- [ ] 9C: Work logs log/correct/confirm/flag, timer start/stop/discard, weekly timesheet grid
- [ ] 9D: Daily updates write own, view team feed; reminders at 16:00 workspace time

### Phase 10 (Holidays, time off, workload)
- [ ] 10A: Calendars (workspace + per team), holidays CRUD + import (400 max), 800 limit/calendar
- [ ] 10B: Time off request/decide/cancel, overlap check, scope mine/review/all, approvers: owner/admin/reporting-manager/team-lead
- [ ] 10C: Workload week/month view with bands (under/balanced/near/over/on_leave/no_capacity), assign-check advisory, partialView for private projects

### Phase 11 (Search)
- [ ] Global search ⌘K: issues, projects, people, comments; filters (project, status, assignee, label, custom field, date range); ranking (relevance + recency); Meilisearch or PostgreSQL FTS

### Phase 12A (Reports)
- [ ] Burndown, velocity, cumulative flow, cycle time, lead time; filters project/team/person/date; embeddable charts

### Phase 12B (Import/Export)
- [ ] 12B-1: CSV export issues (100k rows, filters, streaming, BOM, formula injection protection, rate limited 5/hr)
- [ ] 12B-2: CSV import upload/map/preview/check/confirm/run/report (5MB, 5k rows, 60 cols; Jira preset; draft 24h TTL; worker job with progress/cancel; signed report link 5min)

### Phase 13A (Security, admin, personal)
- [ ] 2FA TOTP enroll/confirm/disable, recovery codes (10, shown once), 5-attempt lockout 15min; sessions list/revoke/revoke-others; personal data export JSON (3/day); audit log filters + CSV export (100k) + retention (365-36500 days)

### Phase 13B (Offboarding, 2FA reset)
- [ ] Offboarding preview + single transaction: reassign issues/reviews, transfer projects, clear timer/time-off/blockers; owner cannot offboard self or owner; admin cannot offboard admin
- [ ] 2FA reset request/cancel (20h delay), public cancel token (rate limited), admin-only reset, owner cannot be reset

### Phase 14 (Platform, custom roles, webhooks)
- [ ] Platform admin: org list/view/suspend/reactivate, health/usage/audit, staff 2FA required, 2hr idle timeout
- [ ] Custom roles: clone from preset, edit permission matrix, assign to members
- [ ] Webhooks: org-level, events, HMAC signature, retry with backoff, delivery log

## Troubleshooting

- **`Docker ... pipe/dockerDesktopLinuxEngine: cannot find the file`:** Docker Desktop is not running. Start it and wait for "Engine running". Check with `docker version` (it must show a Server section).
- **Port 3306 already in use / `Unknown authentication plugin sha256_password`:** another MySQL is installed on your PC. That is why the Docker database is published on **3307**. Make sure `DATABASE_URL` in `.env` says 3307. The app reads `.env`, not `.env.example`: if `.env` is missing, run `Copy-Item .env.example .env`.
- **`You cannot have two parallel pages that resolve to the same path`:** an old `src/app/(dashboard)` folder is left over from Phase 1. Delete it and `apps/web/.next`, or unzip into a fresh folder.
- **MinIO image not found:** MinIO is off by default (compose profile `storage`) until file attachments arrive in Phase 7.

- **Prisma cannot download engines:** this project uses the engine-free client (`engineType = "client"`) with the MariaDB adapter. `prisma generate` still wants to fetch engines on some networks; allow `binaries.prisma.sh`.
- **Rate limited while testing:** set `RATE_LIMIT_ENABLED=false` in `.env`.
- **Emails not arriving:** check the worker is running (`pnpm dev` starts it) and look in Mailpit, not your inbox.
- **Theme flashes on load:** `next-themes` sets `data-theme` before paint. If you see a flash, check nothing else writes to `<html>`.
