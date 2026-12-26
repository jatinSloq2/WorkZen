# Phase I1: public API and API keys

Needs Phase I0 applied first. Copy `apps/` and `apply-phase-i1.mjs` into the repo root, then:

    node apply-phase-i1.mjs
    pnpm --filter @work/api db:deploy
    pnpm --filter @work/api typecheck
    pnpm --filter @work/api test

Migration: 20273001000000_public_api. New packages: none. New variables: none.

## Make your first key (no screen yet)
In the browser console of the signed-in web app. Set API to your API address and ORG to the workspace id:

    const API = 'http://localhost:4000', ORG = '<workspace id>';
    const call = (method, path, body) => fetch(`${API}/api/v1/organizations/${ORG}/api-keys${path}`,
      { method, credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then((r) => r.json());
    await call('PUT', '/settings', { enabled: true, personalKeys: false });
    await call('POST', '', { name: 'Test', scopes: ['issues:read', 'projects:read'] }); // key is shown once

## Use it
    curl -H "Authorization: Bearer wh_live_..." http://localhost:4000/api/public/v1/issues?limit=10

Reference: GET /api/public/v1/openapi.json

## Choices made
- Owners and admins make keys with any scope. Members make read-only keys, only if `personalKeys` is on.
- A key limited to one project is deleted if that project is deleted.
- Member emails are never returned.
- Turning the API off stops every key at once.

## Not included
Settings screen and docs page (web app not supplied), the advanced `filter=` parameter.
The OpenAPI file is written by hand, so change it when routes change.
