# Workhuddle

Multi-tenant work management: projects, issues, review, workload. See `project.md` (the plan) for scope and phases and `DESIGN.md` for the look.

**Status:** Phases 0 to 5 are built (setup, accounts, organizations and permissions, teams and people, projects, issues). **Next: Phase 6, Issue upgrades (epics, custom fields, bulk actions, clone, move, merge, trash).** Docs are in [`docs/`](docs/README.md).

## Run it

Needs Node 22, pnpm 9 and Docker.

```bash
pnpm install
pnpm db:migrate   # first time only: confirms the schema and migration agree (see note below)
pnpm dev          # starts MySQL, Redis, Mailpit, applies migrations, then API + worker + web
```

- Web: http://localhost:3000
- API: http://localhost:4000/api/v1/health
- Confirmation and reset emails land in Mailpit: http://localhost:8025

`pnpm dev` creates `.env` and `apps/web/.env.local` from the examples on first run.

| Command                                            | What it does                                                   |
| -------------------------------------------------- | -------------------------------------------------------------- |
| `pnpm test`                                        | All tests. API tests use the `work_platform_test` database.    |
| `pnpm lint`, `pnpm typecheck`, `pnpm format:check` | The same checks CI runs                                        |
| `pnpm db:migrate`                                  | Create and apply a new migration after editing `schema.prisma` |
| `pnpm services:down`                               | Stop the Docker services                                       |

## Layout

```
apps/web         Next.js app (auth screens, workspace shell, members, projects, issues, settings, activity)
apps/api         Express API + BullMQ worker (src/jobs), Prisma schema in prisma/
packages/shared  Zod schemas, types, roles and the permission matrix, used by both
```

The browser talks only to the web origin. Next proxies `/api/*` to the API, so the session cookie is first-party.

## Phase 1: accounts

| Endpoint                                        | Notes                                                |
| ----------------------------------------------- | ---------------------------------------------------- |
| `POST /auth/register`                           | Same response whether or not the email exists        |
| `POST /auth/verify-email`                       | Single use, 24 hours                                 |
| `POST /auth/resend-verification`                | Replaces the previous link                           |
| `POST /auth/login`                              | Needs a confirmed email. Sets the session cookie     |
| `POST /auth/logout`                             | Revokes the session in the database                  |
| `GET`, `PATCH /auth/me`                         | Current user, update name                            |
| `POST /auth/forgot-password`, `/reset-password` | Single use, 1 hour. Resetting signs out every device |
| `POST /auth/change-password`                    | Signs out the other devices                          |

How it works:

- **Sessions:** a random 256-bit token in an HTTP-only, SameSite=Lax cookie. Only its SHA-256 is stored. 30-day lifetime (`SESSION_TTL_DAYS`).
- **Passwords:** Argon2id.
- **Cross-site protection:** SameSite=Lax plus an Origin check on every state-changing request.
- **Rate limits (Redis-backed):** login 10 per 15 minutes per IP and email; register 10 per hour per IP; forgot-password and resend 5 per hour per IP and email.
- **Email:** sent by the worker through a BullMQ queue, 5 attempts with exponential backoff.
- **Cleanup:** the worker deletes sessions and tokens that have been dead for a week.

## Phase 2: organizations and permissions

Workspaces with members, roles, invitations and an activity log. Every organization route is `/api/v1/organizations/:orgId/...` and refuses non-members with 404. See [docs/api.md](docs/api.md), [docs/permissions.md](docs/permissions.md) and [docs/architecture.md](docs/architecture.md).

## Phase 3: teams and people

Departments, teams (several leads, people in several teams), employee profiles with skills and a reporting manager, and weekly capacity with effective dates. A team lead runs only the teams they lead. See [docs/api.md](docs/api.md) and [docs/permissions.md](docs/permissions.md).

## Phase 4: projects

Projects with unique keys, an owner and manager, public or private visibility, direct members and assigned teams, milestones, an overview, and archiving. Private projects are hidden from everyone who is not in them, with one shared visibility rule. See [docs/permissions.md](docs/permissions.md).

## Phase 5: issues

Issues with per-project numbers (`WEB-12`), type, priority, assignee, reviewer, dates, estimate, labels, one-level subtasks and blocking or related links. Assigning follows the role scopes; private-project issues are hidden everywhere. Status changes and the board arrive in Phase 7. **Phase 6 adds: epics & hierarchy, custom fields, bulk actions, clone, move, merge, and trash.** See [docs/api.md](docs/api.md) and [docs/permissions.md](docs/permissions.md).

## Docs

[docs/README.md](docs/README.md) lists everything: development, architecture, API, permissions, database, design system, decisions.

## Things to know

- **The Phase 0 to 5 migrations were written by hand.** My build environment could not download Prisma's engines. Run `pnpm db:migrate` once: if it reports the database is in sync, nothing to do. If it offers a new migration, accept it and commit it.
- **Prisma runs without its native engine** (`engineType = "client"` with the MariaDB driver adapter, which also works for MySQL). To go back to the standard engine, remove that line from `schema.prisma` and the adapter from `src/lib/prisma.ts`.
- Docker Compose and the MySQL 8.4 connection were not run in my environment. The tests ran against MariaDB 10.11 and Redis.
- Rate limits and queue retries use Redis, so Redis must be up in every environment except tests.
