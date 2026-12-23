# Architecture

A modular monolith: one Express API, one BullMQ worker process, one Next.js web app, in a pnpm monorepo.

```
apps/web         Next.js (App Router), Tailwind v4, TanStack Query
apps/api         Express 5 API + worker (src/jobs), Prisma schema in prisma/
packages/shared  Zod schemas, DTO types, roles and the permission matrix
```

The browser only talks to the web origin. Next proxies `/api/*` to the API, so the session cookie is first-party and there is no CORS.

## Backend modules

`apps/api/src/modules/<name>/` holds `routes`, `controller`, `service`, `repository` (and `validators` or `emails` where needed).

- **routes** wire middleware in order.
- **controller** is thin: read the request, call the service, shape the response.
- **service** holds every business rule, opens transactions and writes the activity log.
- **repository** is the only place that talks to Prisma. Every query that touches company data takes the organization id.

| Module          | Owns                                                            |
| --------------- | --------------------------------------------------------------- |
| `auth`          | Accounts, sessions, verification, password reset                |
| `organizations` | Create, settings, overview, the org router that mounts the rest |
| `members`       | List, role change, remove, leave, transfer ownership            |
| `invitations`   | Invite, resend, revoke, preview, accept                         |
| `audit`         | Activity log: `record()` and the list endpoint                  |

## Phase 3 modules

`departments`, `teams` and `people` follow the same shape as members. Two things are new:

- **Scoped permissions.** Route middleware answers "may this role ever do this" (`teams.manage`). The service then answers "to this object" by looking up whether the caller leads the team, or leads a team the person is in (`teams.service.accessTo`, `people.service.accessTo`). Scopes come from the permission table in `@work/shared`.
- **Responses carry capabilities.** Teams return `canManage` and `canAdminister`; people return `access`. The web app shows or hides controls from these instead of re-deriving rules, and the API still checks every request.

## Phase 4 module

`projects` follows the same layers. Its one cross-cutting piece is `visibleProjects()`: every query that returns projects adds it, and a project the caller cannot see answers 404 like a missing one. The service builds the project page (`ProjectDetailDto`) in one place, and every mutation returns that fresh page, so the web app writes it straight into its cache.

## Phase 5 modules

`issues` and `labels` follow the same layers. Three rules matter:

- **Visibility.** `visibleIssues()` wraps `visibleProjects()`. Every query that returns issues uses it, so an issue in a hidden project answers 404 like a missing one. Search, reports and notifications must use it too.
- **Numbering.** The create transaction raises `projects.issue_counter`, which locks the project row, so numbers never collide.
- **Scoped assigning.** The route checks `issues.create`; the service then applies the narrower `issues.assign` scope (who may assign whom) and the delete rule. Responses carry `access` so the web app can show the right controls.

## Phase 6 modules (Issue upgrades)

### 6A: `issues` (extended for hierarchy)
- **Hierarchy:** parent-child (epic > story/task > subtask), max 3 levels, epics always top-level. `progress` computed on read (direct children in Done).
- **Transition:** `POST /issues/:ref/transition` with status, reason; writes history + outbox event in one transaction. Server validates: skipped stage, blocked, approval required, open children, issue changed.
- **Project setting:** `allowDoneWithOpenChildren` (owner/admin only).

### 6B: `custom-fields`
- **Fields:** 8 types (text, number, date, single_select, multi_select, checkbox, person, link), org/project scope, required on create/transition, 50 field/option limits.
- **Values:** Stored on issue, filtered by field scope. `cf=` query filter for text contains, number/date ranges, checkbox, person, select options.

### 6C: `issues` (bulk)
- **Bulk actions:** status, assignee, priority, labels (add/remove/set), due_date, move project, delete (to trash). Max 200 issues. Per-issue `issues.bulk` scope check. Response: done/refused/failed summary.

### 6D: `issues` (clone, move, merge)
- **Clone:** Up to 100 with children. New number, same project. Copies fields, labels, custom values. Not assignee, links, comments.
- **Move:** Top-level only, children follow. New keys in target, old keys in `issue_key_aliases`.
- **Merge:** Same project only. Source gets `mergedInto`, read-only. Links caller can see transfer to target.

### 6E: `issues` (trash)
- **Soft delete:** `deleted_at`, `deleted_by_id` on issue + subtasks. Trash view: roots only with `deletedBy`, `childCount`, `daysLeft`.
- **Restore:** Issue + children deleted with it. `PARENT_IN_TRASH` blocks if parent still trashed.
- **Purge:** Daily worker job deletes > 30 days in trash. Logs `issue.purged` no actor.

## Phase 7 modules (Workflow, Kanban, command palette)

### 7A: `workflow`
- **Statuses:** Ordered, category (backlog/todo/in_progress/done), icon, color, WIP limit. **Moves:** from→to allowed transitions. **Switches:** `reviewRequired`, `testingRequired` per project (owner/admin).
- **Board:** Columns = statuses. Drag-drop persists via transition endpoint. Server validates every move (409 codes).

### 7B: `board` (web)
- **Drag-drop:** Optimistic UI, rollback on 409. List view grouped by status.
- **Command palette:** ⌘K opens, searches issues (key/title), projects, people, commands.

### 7C: `issues` (bulk transition)
- **Bulk status from board:** Optional `reason` for each issue needing one. History tab on issue detail.

## Phase 8A modules (Comments, reactions, attachments)

### `comments`
- **CRUD:** Create, edit own, delete own. Moderate (delete anyone's): owner, admin, project owner/manager.
- **Permissions:** `comments.create`, `comments.moderate`.

### `reactions`
- **Emoji picker** on comments/issues. One per user per target. `reactions.create`.

### `attachments`
- **Upload:** 50MB max, 10 per issue. Virus scan stub. Moderate (remove anyone's): owner, admin, project owner/manager.
- **Permissions:** `attachments.upload`, `attachments.moderate`.

## Phase 8B modules (Notifications)

### `notifications`
- **Inbox:** Read/unread, per-kind preferences (in-app/email), quiet hours, digest (off/daily/weekly).
- **Outbox pattern:** Transactional write to `notification_outbox`, worker sends email (Mailpit) + pushes Socket.IO.
- **Socket.IO:** `/socket.io` on API origin. Session cookie + `Origin` = `WEB_ORIGIN`. Room `user:<userId>`. Events: `notification:new`, `notification:unread`. Re-check access on push.
- **Web polling:** Unread count every minute and on focus.
- **Unsubscribe:** Public endpoint, single-use SHA-256 token, 30-day TTL, rate limited.

## Phase 9 modules (Accountability & time)

### `reviews`
- **Request/Submit/Decide:** Reviewers + comment. Decision: approve / changes_requested (comment required). `work.approve` scope. `allowSelfApproval` project setting (owner/admin).

### `blockers`
- **Raise/Resolve:** Reason + optional blocking issue. Summary grouped by project/person.

### `work-logs` & `timer`
- **Log:** Own time only. Correct (admin, with reason). Confirm flagged. Timer: start/stop/discard, one at a time.
- **Timesheets:** Weekly grid per person.

### `daily-updates`
- **Write own:** Date-scoped. **View:** Team feed. Reminders at 16:00 workspace time.

## Phase 10 modules (Holidays, time off, workload)

### `holidays`
- **Calendars:** Workspace + per team. Holidays CRUD + import (400 max, all-or-nothing). 800 limit/calendar.

### `time-off`
- **Request/Decide/Cancel:** Overlap check. Scopes: mine, review (caller may decide), all (caller may see). Approvers: owner, admin, reporting manager, team lead.
- **Visibility:** 404 for entries caller cannot see.

### `workload`
- **Week/Month view:** Bands (under/balanced/near/over/on_leave/no_capacity). Per person: scheduled/holiday/leave/available/remaining/utilization.
- **Assign-check:** Advisory only. Projected band for assignee's week of due date.
- **Partial view:** Private project issues hidden, `partialView` flag.

## Phase 11 module (Search)

### `search`
- **Global:** ⌘K searches issues, projects, people, comments. Filters: project, status, assignee, label, custom field, date range.
- **Ranking:** Relevance + recency. Backend: Meilisearch or PostgreSQL FTS.

## Phase 12A module (Reports)

### `reports`
- **Charts:** Burndown, velocity, cumulative flow, cycle time, lead time. Filters: project/team/person/date. Embeddable.

## Phase 12B modules (Import/Export)

### `exports` (12B-1)
- **CSV export issues:** 100k rows max, streaming, BOM, formula injection protection (leading apostrophe). Filters match issue list. Rate limited 5/hr per person.

### `imports` (12B-2)
- **Upload/Map/Preview/Check:** 5MB, 5k rows, 60 cols, 10k char/cell. Jira preset. Draft 24h TTL.
- **Confirm/Run/Report:** Worker job with progress (queued/running/completed/failed/canceled), cancel, signed report link (5min). Audit: import.started/completed/canceled/failed/report_downloaded.

## Phase 13A modules (Security, admin, personal)

### `auth` (extended)
- **2FA:** TOTP enroll/confirm/disable, recovery codes (10, shown once), 5-attempt lockout 15min. Per-address rate limits.
- **Sessions:** List own, revoke one, revoke others. Revoked refused on next request.
- **Personal data export:** JSON (3/day), signed download, no envelope. Account, sessions, per-workspace data.

### `audit` (extended)
- **Filters:** from, to, actorId, action, resourceType. CSV export 100k rows. Retention: null (forever) or 365-36500 days. Owner/admin only.

## Phase 13B modules (Offboarding, 2FA reset)

### `members` (offboarding)
- **Preview:** Open issues by project, pending reviews, blockers, timer, time off, projects run, teams, sessions.
- **Offboard:** Single transaction reassign issues/reviews, transfer projects, clear timer/time-off/blockers. Owner cannot offboard self/owner. Admin cannot offboard admin.

### `two-factor-reset`
- **Request/Cancel:** 20h delay. Public cancel token (rate limited). Admin-only reset. Owner cannot be reset.

## Phase 14 modules (Platform, custom roles, webhooks)

### `platform-admin`
- **Org management:** List/view/suspend/reactivate. Health/usage/audit. Staff 2FA required, 2hr idle timeout. 120 req/min.

### `custom-roles`
- **Clone from preset,** edit permission matrix, assign to members.

### `webhooks`
- **Org-level:** Events, HMAC signature, retry with backoff, delivery log.

## Request path

For everything under `/api/v1/organizations/:orgId`:

```
requireAuth -> requireOrgMember -> validate -> requirePermission -> controller -> service -> repository
```

1. `requireAuth` resolves the session cookie.
2. `requireOrgMember` loads the caller's membership in `:orgId`. No membership, bad id or unknown organization all give the same `404 ORGANIZATION_NOT_FOUND`.
3. `validateBody` / `validateQuery` parse with the shared Zod schemas.
4. `requirePermission('x')` checks the role against the matrix.
5. The service re-checks anything that depends on the target (for example "an admin cannot change another admin").

Hiding a button in the web app is not security. The server checks every permission.

## Tenant isolation

Four layers:

1. **Gate:** non-members never get past `requireOrgMember`.
2. **Scoped queries:** repositories filter on `organization_id` together with the record id. A membership id from another tenant matches nothing.
3. **Schema:** every company-owned table carries `organization_id`.
4. **Tests:** `isolation.test.ts` calls every organization route as the other tenant and checks both the 404 and that nothing changed.

## Transactions and the activity log

Changes that matter run in one transaction with their log entry (`audit.record(tx, ...)`). A change and its log line either both happen or neither does.

Races are handled with compare-and-set updates (`updateMany` with the expected previous value, check the count). Examples: role changes, ownership transfer, invitation acceptance.

## Background work

The worker (`apps/api/src/jobs/worker.ts`) sends email from a BullMQ queue (5 attempts, exponential backoff) and runs a daily cleanup of dead sessions, tokens and invitations. A queue outage never fails a request: invitation emails can be resent.

## Web app

```
src/app/(auth)        sign in, register, reset, verify, accept invitation
src/app/(app)         everything behind a session
  w/[slug]/...        workspace pages: overview, members, settings, activity
  new-workspace, profile
src/components        ui/ primitives, layout/ (page, bento, states), navigation/ (shell)
src/features          api.ts + hooks per feature; org-context for role and can()
src/styles            tokens.css, themes.css, globals.css
```

- `(app)/layout.tsx` is the session gate. `AppShell` draws the sidebar, topbar and command palette once and swaps pages inside it.
- `features/organizations/org-context.tsx` gives pages `useOrg()`: the workspace, the viewer's role and `can(permission)`.
- Data comes through TanStack Query. Keys: `['organizations']`, `['members', orgId, query]`, `['invitations', orgId, page]`, `['activity', orgId, page, action]`, `['organizations', orgId, 'overview']`.
- The last workspace used is remembered in `localStorage` (`wz-last-workspace`).
