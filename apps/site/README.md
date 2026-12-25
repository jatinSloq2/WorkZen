# Workhuddle marketing site (`@work/site`)

The public website, separate from the product app in `apps/web`.

Run from the repository root:

```bash
pnpm install
pnpm --filter @work/site dev         # http://localhost:3001
pnpm --filter @work/site typecheck
pnpm --filter @work/site build
```

The root `pnpm dev` does not start the site.

| Variable (`.env.example`)   | Used for                                        |
| --------------------------- | ----------------------------------------------- |
| `NEXT_PUBLIC_APP_URL`       | Where `/login` and `/signup` redirect to        |
| `NEXT_PUBLIC_SITE_URL`      | Sitemap, robots, social image and share links   |
| `NEXT_PUBLIC_CONTACT_EMAIL` | Contact form. Empty means the form is not shown |

## Documents

- [docs/DESIGN.md](docs/DESIGN.md): colours, type, layout, motion and screenshots
- [docs/ROADMAP.md](docs/ROADMAP.md): what is done, what is open and how to do it
- [BLUEPRINT.md](BLUEPRINT.md): the original plan
