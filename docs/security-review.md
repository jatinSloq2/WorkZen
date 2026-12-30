# Security and speed review

A code review, not a penetration test. Nothing was run against the live site.

## Checked and holding up
- Routes under a workspace check membership first; strangers get 404. Writes by id load the record
  inside the workspace first (spot checked, not every one of them).
- Passwords, sessions, API keys and tokens are stored hashed; integration secrets encrypted.
- Cross-site requests: SameSite=Lax cookie plus an Origin check.
- Outgoing webhooks refuse internal addresses; incoming GitHub events check a signature.
- No unsafe HTML rendering, no SVG uploads, redirects stay on this site.

## Fixed
- Per-address limits counted the web proxy instead of the visitor.
- Chat search had no limit. Web pages lacked HSTS and framing rules.

## Open, worth deciding
- No script Content-Security-Policy on the web app (needs nonces).
- A linked Google account cannot be unlinked, and survives a password reset.
- API keys keep working after their creator changes password (they end on revoke or removal).
- A project manager choosing a Slack channel sees the names of private channels the app was
  invited to.
- Not reviewed: dependencies (`pnpm audit`), server and database settings, billing.

## Speed
- Render and the database are both configured for Singapore.
- The free instance runs the API and worker together and sleeps when idle. That limits speed more
  than the code does; a paid instance with a separate worker is the real fix.
- Lighter delivery loops and more warm database connections were added.
