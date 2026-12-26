# Phase I0: integration foundation (API)

Copy `apps/` and `apply-phase-i0.mjs` into the repo root, then run:

    node apply-phase-i0.mjs
    openssl rand -base64 32        # put it in .env as INTEGRATION_ENCRYPTION_KEY
    pnpm --filter @work/api db:deploy
    pnpm --filter @work/api typecheck
    pnpm --filter @work/api test

Production API **and worker** need INTEGRATION_ENCRYPTION_KEY or they will not start.
Add it to `.env.example` and your deployment settings too.

Migration: 20272901000000_integration_foundation. New packages: none.

Endpoints (owner and admin), under /api/v1/organizations/:orgId/integrations:
- GET /
- PUT /settings/:kind        { "enabled": true }
- POST /connections/:id/disable
- DELETE /connections/:id

Not in this delivery: the Integrations settings screen (web app not supplied), personal tokens
(none exist until I1), project manager links (I4 and I7). `integrations.manage` is checked inside
the API module; it can move to the shared package later.
