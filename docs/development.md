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

1. As an owner or manager: open a project, Issues tab, New issue. Create two; they are numbered KEY-1 and KEY-2.
2. Open one: change the priority, add a due date in the past (it shows Overdue), type an estimate, add labels (create one inline).
3. Add a subtask, and link the two issues (Blocks). Open the other one and see Blocked by.
4. As an Employee: assign an issue to yourself with Assign to me; try someone else (the API refuses). My issues lists it.
5. In a private project, check an Employee who is not in it cannot open its issue links, and cannot be assigned one until added.
6. Delete an issue; it disappears from every list and its number is not reused.

## Try Phase 5 by hand

1. Open a project, Issues tab, New issue. Give it a type, priority, due date and estimate. It gets the next number, such as `WEB-1`.
2. Open it: edit the title and description, add labels (type a new name to create one), set a reviewer, assign someone.
3. Add subtasks and see the progress count on the parent. Link two issues as Blocks and Blocked by; try to make a loop.
4. Sign in as an Employee: they can assign only themselves. My issues shows their work; the overview lists it.
5. Make the project private and check the Employee loses the issue, its link and its key URL (404). Archive the project and see it go read-only.

## Try Phase 5 by hand

1. Project, Issues tab, New issue. Open it: the key is `KEY-1`.
2. Add a subtask, a label, a due date in the past (Overdue) and an estimate.
3. Link two issues as blocks and try to link them back (refused).
4. As an Employee, assign yourself only; as an admin assign anyone.
5. Make the project private: a non-member cannot open its issues.

## Try Phase 5 by hand

1. In a project, open the Issues tab and create an issue: it is numbered `KEY-1`. Create more and watch the numbers climb.
2. Open an issue: change priority, dates and estimate, add labels, and add a subtask and a link by key.
3. As an Employee, try to assign someone else (refused) and then yourself.
4. In a private project, confirm a non-member gets "does not exist" for its issues, and that a link to one is hidden for them.
5. Issues > Manage labels: rename, recolour and delete a label. Filter the list by label and by Hide subtasks.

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

Phase 0 to 2 migrations were written by hand because the authoring environment could not download Prisma's engines. After the first `pnpm db:migrate`:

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

- [ ] Migration, validation and permission checks exist
- [ ] API and screens work, including loading, empty and error states
- [ ] Important actions are logged and notified
- [ ] Tests pass, including cross-organization access
- [ ] It is documented, deployed and checked

## Troubleshooting

- **`Docker ... pipe/dockerDesktopLinuxEngine: cannot find the file`:** Docker Desktop is not running. Start it and wait for "Engine running". Check with `docker version` (it must show a Server section).
- **Port 3306 already in use / `Unknown authentication plugin sha256_password`:** another MySQL is installed on your PC. That is why the Docker database is published on **3307**. Make sure `DATABASE_URL` in `.env` says 3307. The app reads `.env`, not `.env.example`: if `.env` is missing, run `Copy-Item .env.example .env`.
- **`You cannot have two parallel pages that resolve to the same path`:** an old `src/app/(dashboard)` folder is left over from Phase 1. Delete it and `apps/web/.next`, or unzip into a fresh folder.
- **MinIO image not found:** MinIO is off by default (compose profile `storage`) until file attachments arrive in Phase 7.

- **Prisma cannot download engines:** this project uses the engine-free client (`engineType = "client"`) with the MariaDB adapter. `prisma generate` still wants to fetch engines on some networks; allow `binaries.prisma.sh`.
- **Rate limited while testing:** set `RATE_LIMIT_ENABLED=false` in `.env`.
- **Emails not arriving:** check the worker is running (`pnpm dev` starts it) and look in Mailpit, not your inbox.
- **Theme flashes on load:** `next-themes` sets `data-theme` before paint. If you see a flash, check nothing else writes to `<html>`.
