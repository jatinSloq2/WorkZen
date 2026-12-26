# Integrations and team chat: progress

Last updated 26 December 2026.

## Where things stand

| Phase | Work | State |
| --- | --- | --- |
| I0 | Integration foundation | Code complete, waiting for your testing |
| I1 | Public API and API keys | API works and is wired in. No settings screen or reference page yet |
| I2 | Outgoing webhooks | Not started |
| I3 | Calendar feed (iCal) | Not started |
| C1 to C4 | Team chat | Not started |
| I4 to I7 | GitHub, Slack, Google sign-in, email-in | Not started |

## Done in I0

- Tables `integration_settings` and `integration_connections`, with secrets encrypted by their own key.
- Permission `integrations.manage` (owner and admin).
- Endpoints to list, turn on or off, disable and disconnect, each audited.
- Removing or offboarding a member disables their connections and API keys and emails the owner.
- Suspended workspaces cannot use any connection.
- Integrations screen at `/w/<workspace>/integrations`.

Project manager rights for project-level links arrive with I4 and I7.
No integration can be connected yet, so the screen shows "Coming later" and an empty connection list.

## What was broken and is now fixed

The earlier I0 and I1 files were in the repo, but their apply scripts had not been run.

- `schema.prisma` had none of the four new models, so the API did not type check.
- The integrations and API key routes were not mounted.
- The new audit actions were missing from the shared list.
- One integration test called the wrong object.
- `lib/prisma.ts` had a type error on the TLS option.
- Test workspaces hit the 5 member trial limit (`402`). The test helper now lifts it.
- Lint also checked the `.claude` worktrees.

`PHASE-I0-README.md`, `PHASE-I1-README.md` and any apply scripts are no longer needed.

## Before you deploy

1. Create a key: `openssl rand -base64 32`.
2. Set `INTEGRATION_ENCRYPTION_KEY` for the API and the worker (on Render, in the service's environment). In production they will not start without it.
3. Keep that key stable. Changing it makes stored secrets unreadable.
4. Migrations `20272901000000_integration_foundation` and `20273001000000_public_api` apply with `db:deploy` (Render runs it during the build).

## How to check

    pnpm install
    pnpm --filter @work/api db:deploy
    pnpm typecheck
    pnpm lint
    pnpm test

In the app, as owner or admin: open Integrations. As an employee the menu item should be hidden.

## Next, in order

**Finish I1.** An API keys card on the Integrations screen: turn the API on, allow personal keys,
create a key (shown once), list and revoke. Members need a way in too when personal keys are on,
and today the screen is for owners and admins only. Then a reference page built from
`/api/public/v1/openapi.json`, and a short help page.

**I2, webhooks.** Tables `webhook_subscriptions` and `webhook_deliveries`, events taken from the
existing outbox, a worker job with retries and signing, an address check that refuses private
networks both when saving and when sending, and a delivery log screen.

**I3, calendar feed.** Personal feed links with hashed tokens, showing only what that member can see.

**C1, direct and group chat.** Can run next to the integration phases.

Each phase ships with its migration, tests, screen and an update to this file.

## Decisions still open

See section 13 of the plan. Before I1's screen: should members make their own read-only keys?
The code already supports it and it is off by default.
