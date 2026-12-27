# Free deployment

Browser -> Cloudflare Worker (apps/web) -> Render (API + worker + Redis) -> TiDB Cloud (MySQL)

## 0. Put the code on GitHub
Copy the files from this bundle into the project (same paths). Add `.open-next/` and `.wrangler/`
to `.gitignore`. Make sure no `.env` file is committed. Push.

## 1. Database: TiDB Cloud Starter
1. Sign up at tidbcloud.com, create a free Starter instance in Singapore. Leave the spending limit at 0.
2. In the SQL editor run: `CREATE DATABASE work_platform;`
3. Press Connect, generate a password, and build this URL (letters/numbers password, or URL-encode it):
   `mysql://USER:PASSWORD@HOST:4000/work_platform?sslaccept=strict`

## 2. Frontend: Cloudflare (first pass, to get your URL)
1. dash.cloudflare.com > Workers & Pages > Create > import your GitHub repo.
2. Project name: `workhuddle-web` (must match wrangler.jsonc). Root directory: `/`
   - Build command: `cd apps/web && npx opennextjs-cloudflare build`
   - Deploy command: `cd apps/web && npx opennextjs-cloudflare deploy`
3. Build variable: `API_ORIGIN` = `https://workhuddle-api.onrender.com`
4. Deploy and copy the URL, e.g. `https://workhuddle-web.<you>.workers.dev`

## 3. Backend: Render
1. render.com > New > Blueprint > pick the repo (it reads render.yaml).
2. Fill in:
   - `DATABASE_URL`: from step 1
   - `WEB_ORIGIN`: the Cloudflare URL, no trailing slash
   - `TWO_FACTOR_ENCRYPTION_KEY`: run
     `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`
     Save it somewhere safe and never change it.
   - `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`: from step 5 (can be added later)
3. After it deploys, open `https://<your-api>.onrender.com/api/v1/health`.
4. If the Render URL differs from the one in step 2.3, change `API_ORIGIN` in Cloudflare and
   **rebuild** (it is baked in at build time).

## 4. First account
Register on the site. No email will arrive yet, so verify yourself in the TiDB SQL editor:
`UPDATE work_platform.users SET email_verified_at = NOW() WHERE email = 'you@example.com';`

## 5. Email (Render free blocks SMTP, so use the built-in Gmail API sender)
1. Google Cloud console: create a project, enable the Gmail API, create a "Web application" OAuth
   client with redirect URI `<WEB_ORIGIN>/api/v1/platform-admin/mail/callback`.
2. Put the client ID and secret into Render.
3. Sign in to your site and turn on two-factor in your profile.
4. On your computer, set DATABASE_URL, WEB_ORIGIN and TWO_FACTOR_ENCRYPTION_KEY in `.env` to the
   production values, then run:
   `pnpm --filter @work/api platform-staff create you@example.com --role operator`
   Restore your local `.env` afterwards.
5. Open `<WEB_ORIGIN>/platform/email` and connect Gmail.
Note: while the Google app is in "Testing", the connection expires after 7 days. Publish it to stop that.

## 6. Keep it awake
Render free sleeps after 15 idle minutes, which also stops the worker. Ping
`/api/v1/health` every 10 minutes with UptimeRobot or cron-job.org.

## Limits
- Redis on Render free is in memory only: queued jobs can be lost on a restart.
- File attachments are off. To add them use Cloudflare R2 (asks for a payment method), then set
  S3_BUCKET, S3_ENDPOINT, S3_REGION=auto, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY on Render.
- Live updates use Server-Sent Events through the web app's `/api` path, so web and API can be on
  different domains.
- Cloudflare free allows 10 ms CPU per request. If pages show "Error 1102", that limit was hit.

## 7. Marketing site (apps/site)
Do this after step 1. In Cloudflare, import the same repo again as a second Worker:
- Project name: `workhuddle-site`. Root directory: `/`
- Build command: `cd apps/site && npx opennextjs-cloudflare build`
- Deploy command: `cd apps/site && npx opennextjs-cloudflare deploy`
- Build variables: `NEXT_PUBLIC_APP_URL` = the web app URL, `NEXT_PUBLIC_SITE_URL` = this site's URL,
  `NEXT_PUBLIC_ALLOW_INDEXING=false` until launch
- After deploying, add a runtime **secret** (Settings > Variables and Secrets): `DATABASE_URL`,
  the same TiDB URL as the API
The contact form now uses TiDB's HTTP driver, so it works against TiDB only, not local Docker MySQL.
Delete `apps/site/src/lib/prisma.ts` from your project: it is no longer used.
