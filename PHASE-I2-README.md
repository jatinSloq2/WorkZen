# Phase I2: outgoing webhooks

Needs I0 and I1 first. Copy `apps/`, `docs/` and `apply-phase-i2.mjs` into the repo root, then:

    node apply-phase-i2.mjs
    pnpm --filter @work/api db:deploy
    pnpm --filter @work/api typecheck
    pnpm --filter @work/api test

No new packages or variables. Progress and next steps: docs/INTEGRATIONS_PROGRESS.md

Endpoints (owner and admin), under /api/v1/organizations/:orgId/webhooks:
GET and PUT /settings, GET and POST /, PATCH and DELETE /:id, POST /:id/pause, /:id/resume,
/:id/test, GET /:id/deliveries.

Turn on and create one (browser console, signed in):

    const base = 'http://localhost:4000/api/v1/organizations/<workspace id>/webhooks';
    const call = (method, path, body) => fetch(base + path, { method, credentials: 'include',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());
    await call('PUT', '/settings', { enabled: true });
    await call('POST', '', { name: 'Test', url: 'https://<your receiver>', events: ['issue.status_changed'] });
