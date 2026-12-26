# Integrations and team chat: progress

Last updated 26 December 2026.

## Where things stand

| Phase | Work | State |
| --- | --- | --- |
| I0 | Integration foundation | Code complete, waiting for your testing |
| I1 | Public API and API keys | Code complete, waiting for your testing |
| I2 | Outgoing webhooks | Not started |
| I3 | Calendar feed (iCal) | Not started |
| C1 to C4 | Team chat | Not started |
| I4 to I7 | GitHub, Slack, Google sign-in, email-in | Not started |

The full test suite is **not** confirmed green. Do that before tagging main or starting I2.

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

## Next: I2, outgoing webhooks (section 5 of the plan)

Build in this order:

1. Migration and `schema.prisma`: `webhook_subscriptions` and `webhook_deliveries` (unique on
   event id and subscription), with `organization_id`, composite foreign keys and utf8mb4.
2. Address guard: https only; resolve the host and refuse private, loopback, link-local and
   metadata addresses; connect to the address that was checked; no redirects; timeout and size cap.
   Test this first and use it both when saving and when sending.
3. Subscriptions API under `integrations.manage`, with the signing secret sealed using
   `lib/integration-secrets` and shown once, and audit entries. `webhook` is a new integration
   kind or its own setting, off by default.
4. Events from the existing outbox. Build payloads from what the subscription's creator can see,
   checked at send time.
5. Worker job in its own file: HMAC SHA-256 over timestamp and body, retries at 1 min, 5 min,
   30 min, 2 h and 12 h, pause after 20 failures in a row and tell the creator.
6. Screen: subscriptions, last 100 deliveries, "Send test event".
7. Offboarding and suspension stop deliveries.

After I2: I3 (calendar feed). C1 (direct and group chat) can run next to either.

## Decisions still open

See section 13 of the plan. Members' own read-only keys are built and off by default, so each
workspace decides.
