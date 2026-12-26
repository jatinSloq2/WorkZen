# Workhuddle integrations and team chat: progress

Status on 26 December 2026. "Written" means the code is delivered. **No phase has been type
checked or tested against the real project yet**, so none counts as finished.

## Done (written)

| Phase | What it gives | Zip | Migration |
| --- | --- | --- | --- |
| I0 Foundation | Integration switches, encrypted secrets, disconnect, offboarding cleanup, suspension check | workhuddle-phase-I0 | 20272901000000_integration_foundation |
| I1 Public API | API keys with scopes, `/api/public/v1`, cursor pages, rate limit, OpenAPI file | workhuddle-phase-I1 | 20273001000000_public_api |
| I2 Webhooks | Signed events, retries, auto pause, delivery log, test event, internal-address protection | workhuddle-phase-I2 | 20273101000000_webhooks |

New environment variable (from I0): `INTEGRATION_ENCRYPTION_KEY`.

## Apply in this order

For each phase: copy its `apps/` folder over the project, run its script, then check.
Do I0, then I1, then I2. Never copy an older phase over a newer one, because later files
contain the earlier changes.

    node apply-phase-i0.mjs     # then i1, then i2
    pnpm --filter @work/api db:deploy
    pnpm --filter @work/api typecheck
    pnpm --filter @work/api test

Restart the API **and the worker**. Webhooks are sent by the worker.

## Still open

- Your plan needs main to be green first (shared and web test failures, five lint errors).
- Screens not built: Integrations, API keys, Webhooks and delivery log (needs `apps/web`).
- Help pages: create an API key, verify a webhook signature.

## How to verify a webhook (for the help page)

Header `x-workhuddle-signature: t=<unix seconds>,v1=<hex>`.
Compute HMAC SHA-256 of `<t>.<raw body>` with your `whsec_...` secret and compare with `v1`
using a constant-time comparison. Refuse if `t` is more than 5 minutes old. Use
`x-workhuddle-event-id` to ignore repeats. Retries: 1 min, 5 min, 30 min, 2 h, 12 h.

## What comes next, and how

| Order | Phase | How it will be built | Needed from you |
| --- | --- | --- | --- |
| 1 | I3 Calendar feed | A secret, revocable link per member (token stored hashed) that returns an iCal file: due dates, time off, team time off, holidays. Only what that member can see; others' leave shows as "Away" | Nothing |
| 2 | C1 Direct and group chat | New chat tables, realtime over the existing Socket.IO rooms, paging, edit and delete, unread counts, mute | `apps/web`, `packages/shared` |
| 3 | C2 Channels and threads | Team, project, public and private channels; membership follows teams and projects | Same |
| 4 | I4 GitHub | A GitHub App, verified incoming events, repositories linked to projects, branches and pull requests on issues | Register the GitHub App |
| 5 | I5 Slack | OAuth connection, a channel per project, one-way short messages | Create a Slack app |
| 6 | C3 Mentions, files, cards | Mentions, reactions, attachments, issue cards that respect visibility | |
| 7 | I6 Google sign-in | OpenID Connect; linking an account needs proof of control; two-factor unchanged | Google OAuth credentials |
| 8 | I7 Email-in | A project address, verified provider webhook, SPF/DKIM, limits and quarantine | Domain and email provider |
| 9 | C4 Chat polish | Search, retention, digests, shortcuts, accessibility | |

## Decisions in use

- Admins create API keys; members get read-only personal keys only if switched on.
- Every integration is off until an owner or admin turns it on.
- Still undecided: chat export for owners, viewers posting in chat, free and paid limits.
