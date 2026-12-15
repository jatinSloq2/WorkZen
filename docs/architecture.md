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
