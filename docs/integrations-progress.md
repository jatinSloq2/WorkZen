# Integrations and team chat: progress

Last updated 27 December 2026.

## Where things stand

| Phase | Work | State |
| --- | --- | --- |
| I0 | Integration foundation | Code complete, waiting for your testing |
| I1 | Public API and API keys | Code complete, waiting for your testing |
| I2 | Outgoing webhooks | Code complete, waiting for your testing |
| I3 | Calendar feed (iCal) | Code complete, waiting for your testing |
| C1 | Team chat and direct messages | Code written, not run or tested |
| C2 | Project, public and private channels, threads | Code written, not run or tested |
| UI1 | Chat that works like a messaging app | Code written, not run or tested |
| C3, C4 | The rest of chat | Not started |
| I4 to I7 | GitHub, Slack, Google sign-in, email-in | Not started |

The full test suite is **not** confirmed green. Do that before tagging main.

Order from here: UI1, C3, I4, I5, I6, I7, C4.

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

## Done in I3

- Tables `calendar_settings` and `calendar_feeds` (migration `20273201000000_calendar_feeds`).
- Feeds: my due dates, my time off, team time off (people who approve leave), company holidays.
- Secret links, stored hashed, replaceable and revocable. Off until an owner or admin turns it on.
- Screen at `/w/<workspace>/calendar-feeds` and a card on Integrations.

Not checked: type check, lint, tests, the screens, and a real Google or Outlook subscription.
A link works in Google or Outlook only when the site is on a public https address.

## Calendar options considered

| Option | What it gives | Cost |
| --- | --- | --- |
| Subscription feed (built) | Read only, works with Google, Outlook and Apple | Refresh speed is set by the calendar app |
| Download a .ics file | A one-time copy that never updates | Small |
| Push to Google or Outlook by their APIs | Fast updates | Sign-in per person, stored tokens, provider review |
| Two-way sync | Changes in the calendar come back | Largest, needs conflict rules |
| Calendar view inside Workhuddle | A month view in the app | Planned as Phase 21 |

## Done in C1

- Chat is built on the existing teams. There are no custom group chats.
- Tables `chat_conversations`, `chat_messages`, `chat_participants` (migration
  `20273301000000_team_chat`, which also creates a chat for each existing team).
- Team chat membership is read from `team_members` on every request. Owners and admins get no
  extra access. Permission `chat.post` (everyone except viewers).
- Direct messages, cursor paging, edit for 15 minutes, delete with a marker, unread badge, mute,
  30 messages or edits a minute per person, polling when the socket is down.
- Screens at `/w/<workspace>/chat`, a Chat button on the team page and in the top bar.
- The workspace export holds no chat.
- Changed in C2: nothing is wiped when someone leaves or a team is deleted (see below).
- No new packages or variables.

Not checked: type check, lint, tests, build, the migration and the screens.

## Done in C2

- Migration `20273401000000_chat_channels_threads` (no new tables).
- Owners and admins read and write every team chat and public channel. Private channels and direct
  messages are only for the people in them. Nothing in chat is ever destroyed: a deleted message is
  hidden, not erased.
- Loading: server components prefetch the list and the open conversation. With a live stream there
  is no polling. Without it, one `/chat/unread` request every 20s on the chat screen, 60s elsewhere.
- Leaving a team or channel: read only, up to that moment, marked Left. Team deleted or channel
  archived: read only, marked Closed. Leaving the workspace ends all access.
- Project channel follows project access exactly. No history is kept after losing access.
- Public channels (join to read) and private channels. Owners, admins, managers and team leads
  create them (`chat.channels.create`); the creator or the owner manages them.
- Threads, one level. Edit and delete by the author only, within 15 minutes.
- Screens use the existing components unchanged.
- Live updates use Server-Sent Events (`GET /api/v1/events`), for chat and notifications.
  Socket.IO has been removed.

## Done in UI1

- Conversation list with preview, time, unread and muted; bubbles, grouping and date separators;
  a fixed header and message box; full screen on a phone.
- Plain text box. New messages are stored as before (a document of one paragraph with line
  breaks), so older formatted messages still display and nothing is rewritten. Editing an older
  formatted message within its 15 minutes saves it as plain text.
- Quoted replies replace the thread panel. They use the existing `parent_id` column, so there is
  no migration, and old thread replies appear in the main list as quoted replies.
- The sender chooses a message's id (`clientId`), so Retry never posts twice.
- Drafts and unsent messages are kept in memory only: a page reload loses them.
- API: messages carry `authorId` and `replyTo`, conversations carry `lastMessage`, the members
  endpoint now answers for every kind of conversation, and the replies endpoint is gone.
- No new packages, variables or migration.

Not checked: type check, lint, tests, build and the screens. The API and the web app must be
deployed together.

To check in the browser (two accounts, one desktop and one phone):

1. Send, reply, edit and delete. Delete a message that was quoted: both screens drop its text.
2. Turn the network off, send, turn it on, press Retry. It appears once.
3. Scroll up and receive a message: the view stays and a "new messages" button shows.
4. Open a conversation with more than 30 unread. It opens at the "Unread messages" line.
5. Tap an old quote. It loads back to the original and highlights it.
6. On a phone: open the keyboard, long press a message, swipe one to the right.

## Next: C3

## Decisions still open

See section 13 of the plan. Members' own read-only keys are built and off by default, so each
workspace decides.

## Chat C3: mentions, notifications, reactions, files, issue cards

Code written, not type checked or tested. Migration `20273601000000_chat_mentions_files_reactions`.

Known limits: a mention added by editing does not notify; chat notifications are not marked read
by opening the chat; files stay in storage after a message or workspace is deleted.

## I4: GitHub link

Code written, not type checked or tested. Board cards do not show a pull request marker yet.

### Register the GitHub App (github.com, Settings, Developer settings, GitHub Apps)

- Callback URL: `<web address>/github/callback`
- Tick "Request user authorization (OAuth) during installation".
- Webhook URL: `<API address>/api/v1/webhooks/github`, content type JSON, with a secret.
- Repository permissions, read only: Metadata, Contents (GitHub needs it for push events; no code
  is read or stored) and Pull requests.
- Events: Push, Pull request.
- Generate a client secret and a private key.

Next: I5 (Slack), then I6, I7 and C4.

## C4, small gaps and I6

Code written, not type checked or tested. Message retention was left out on purpose, because chat
messages are never deleted. Google redirect URI: `<web address>/api/v1/auth/google/callback`.

Next: I5 (Slack), which needs a Slack app, and I7 (email-in), which needs a domain and provider.

## I5: Slack

Code written, not type checked or tested. One-way only; link unfurling is not included.
A missing channel is flagged on that project alone, so the other projects keep posting.

Slack app (api.slack.com/apps): redirect URL `<web address>/slack/callback`; bot token scopes
`chat:write`, `chat:write.public`, `channels:read`, `groups:read`, `users:read`,
`users:read.email`. Leave token rotation off.

Next: I7 (email-in), which needs a domain and an inbound email provider.

## Help guides

Written, not type checked or tested. I7 (email-in) is skipped for now by the owner's choice.

## Calendar month view (part of Phase 21)

Written, not type checked or tested. Timeline, Gantt and dependencies are not built.
