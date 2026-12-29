# Server setup for integrations

For whoever runs the server. People using the app never need this. Replace `<web>` with the web
address. Put the values in the API (and worker) settings and restart them.

## Secrets
`INTEGRATION_ENCRYPTION_KEY`: `openssl rand -base64 32`. Required in production.

## GitHub
GitHub, Settings, Developer settings, GitHub Apps.
- Callback URL: `<web>/github/callback`; tick "Request user authorization (OAuth) during installation".
- Webhook URL: `<web>/api/v1/webhooks/github`, content type JSON, with a secret.
- Read-only permissions: Metadata, Pull requests, Contents. Events: Push, Pull request.
- Variables: the six `GITHUB_*` in `.env.example`.

## Slack
api.slack.com/apps.
- Redirect URL: `<web>/slack/callback`.
- Bot scopes: chat:write, chat:write.public, channels:read, groups:read, users:read, users:read.email.
- Variables: `SLACK_CLIENT_ID`, `SLACK_CLIENT_SECRET`.

## Google sign-in
Google Cloud Console, the OAuth client in `GOOGLE_CLIENT_ID`.
- Redirect URI: `<web>/api/v1/auth/google/callback`.
