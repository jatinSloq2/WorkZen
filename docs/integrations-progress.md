# Integrations and team chat: progress

Last updated 26 December 2026.

## Where things stand

| Phase | Work | State |
| --- | --- | --- |
| I0 | Integration foundation | Code complete, waiting for your testing |
| I1 | Public API and API keys | Code complete, waiting for your testing |
| I2 | Outgoing webhooks | Code complete, waiting for your testing |
| I3 | Calendar feed (iCal) | Not started |
| C1 to C4 | Team chat | Not started |
| I4 to I7 | GitHub, Slack, Google sign-in, email-in | Not started |

The full test suite is **not** confirmed green. Do that before tagging main or starting I3.

## Done in I0

- Tables `integration_settings` and `integration_connections`, with secrets encrypted by their own key.
- Permission `integrations.manage` (owner and admin).
- Endpoints to list, turn on or off, disable and disconnect, each audited.
- Removing or offboarding a member disables their connections and API keys and emails the owner.
- Suspended workspaces cannot use any connection.
- Integrations screen at `/w/<workspace>/integrations`.

Project manager rights for project-level links arrive with I4 and I7.

## Done in I1

API (`apps/api/src/modules/api-keys` and `public-api`):

- Keys are hashed, shown once, limited by scope, optionally by project and expiry date.
- Public API under `/api/public/v1`, 600 requests per key per hour, OpenAPI file at
  `/api/public/v1/openapi.json`.

Web (`apps/web/src/features/api-keys`):

- API keys card on the Integrations screen: turn the API on and off, allow personal keys,
  create, list and revoke. Owners and admins see every key.
- `/w/<workspace>/api-keys` for everyone else. They reach it from a card on Settings, which shows
  when personal keys are on or they still have keys. They make read-only keys only.
- `/w/<workspace>/api-keys/reference`, built from the OpenAPI file.
- `/w/<workspace>/api-keys/help`.

No new migration, package or required variable.

Checked for the web changes: type check, lint, `model.test.ts` and the palette tests pass.
Not checked: the screens in a browser, `next build`, and the API tests.

## To check in the browser

1. As owner: Integrations. Turn the API on, create a key, copy it, close the dialog.
2. `curl -H "Authorization: Bearer <key>" <web address>/api/public/v1/projects`
3. Allow personal keys. As an employee: Settings, "Manage my API keys". Only read scopes show.
4. Revoke the key and run the curl again. It should answer 401.
5. Open the reference and help pages, on a phone width too.

## Before you deploy

1. `INTEGRATION_ENCRYPTION_KEY` (`openssl rand -base64 32`) must be set for the API and worker.
   Keep it stable.
2. Migrations `20272901000000_integration_foundation` and `20273001000000_public_api` apply with
   `db:deploy`.
3. Recommended: set `NEXT_PUBLIC_API_URL` (web build variable) to the API's own public address,
   such as `https://api.example.com`. The help and reference pages then show it.
   Without it they show the web address, which forwards to the API. Then all scripts may reach the
   API from the proxy's address, and the limit on bad keys (100 per 15 minutes per address) is
   shared by everyone: one broken script could get others a 429. Check what `req.ip` is in
   production and `TRUST_PROXY`.

## Known limits

- The project list when creating a key shows the first 100 projects.
- The OpenAPI file is written by hand. Change it when routes change.
- The advanced `filter=` parameter is not in the public API.
- The plan asks for request logging and a versioned reference. Both exist; there is no usage
  screen.

## Done in I2

- Tables `webhook_settings`, `webhook_subscriptions`, `webhook_deliveries` (migration
  `20273101000000_webhooks`).
- Signed events, retries, pause after 20 failures, 30-day delivery log, test event.
- Only public https addresses are called, checked when saving and again when sending.
- Removing a member disables their webhooks and deletes the signing secrets.
- Webhooks card on the Integrations screen and a help page at `/w/<workspace>/integrations/webhooks`.

The worker sends the webhooks, so restart it too.

Not checked: type check, lint, tests and the screens in a browser.

To check in the browser: turn webhooks on, add an https receiver, send a test event, open
Deliveries, then change an issue's status.

## Next: I3, calendar feed (section 6 of the plan)

1. Table of feeds with a hashed token, per member.
2. An iCal file of due dates, time off, team time off and holidays, limited to what the member
   can see. Other people's leave shows as "Away".
3. A screen to create, copy, regenerate and revoke links.

Then C1 (direct and group chat), C2, I4 (GitHub), I5 (Slack), C3, I6 (Google sign-in),
I7 (email-in) and C4, in the plan's order.

## Decisions still open

See section 13 of the plan. Members' own read-only keys are built and off by default, so each
workspace decides.
