# Roadmap

State as of 24 December 2026. Phases follow [BLUEPRINT.md](../BLUEPRINT.md), plus a launch phase.

| Phase | Scope                                                | State                              |
| ----- | ---------------------------------------------------- | ---------------------------------- |
| 1     | Blueprint                                            | Done                               |
| 2     | Navigation, footer, home page                        | Built. Screenshots and checks open |
| 3     | Feature, solution and pricing pages                  | First version. Content thin        |
| 4     | Resources, comparisons, legal, SEO, forms, analytics | Partly done                        |
| 5     | Launch                                               | Not started                        |

## Phase 2: home page

**Done:** header and menus, footer, light and dark themes, all home sections, scroll and hero animation, interactive demos, screenshot placeholders.

**Open**

| Task                                    | How                                                                                                                                         |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Add real screenshots (12)               | See [DESIGN.md](DESIGN.md#screenshots)                                                                                                      |
| Check the wording against the product   | Read the home page beside the running app. Edit the arrays at the top of each file in `components/sections/`                                |
| Stacking cards need a 760px tall window | Shorten the card, then lower `min-height` in both `reveal.tsx` and `globals.css`                                                            |
| Announcement bar                        | Add a component in `components/navigation/` and render it above the header in `app/layout.tsx`. Only when there is something to announce    |
| Integrations and customer proof         | Add sections only when real ones exist                                                                                                      |
| Unused 3D scene                         | `components/3d/workflow-scene.tsx` is not imported. Either use it, or delete it and remove `three`, `@react-three/fiber` and `@types/three` |
| Browser and device check                | Chrome, Firefox, Safari, a real phone; reduced motion on and off                                                                            |

## Phase 3: feature, solution and pricing pages

**Done:** 8 feature pages, 9 solution pages, both overview pages, a pricing page that says plans are not published.

**Open**

| Task                                         | How                                                                                                                                                     |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Own visual for each feature page             | All show the same dashboard. Pass a `Shot` as the child of `Detail` in `app/features/[slug]/page.tsx`, with one entry per feature in `content/shots.ts` |
| Solution pages have an empty problem section | `points` is `[]` in `content/solutions.ts`. Write three `[title, text]` pairs for each                                                                  |
| More detail and unique FAQs                  | Add fields to the `Page` type in `content/features.ts`, then render them in `page-kit.tsx`                                                              |
| Real pricing                                 | Decide the plans first. Then build cards, a monthly/yearly toggle and a comparison table in `app/pricing/page.tsx`                                      |

## Phase 4: resources, legal, SEO, forms, analytics

**Done:** guides, templates, help, FAQ and about pages; comparison checklists; sitemap, robots file and social image; contact form that opens the visitor's email app.

**Open**

| Task                 | How                                                                                                                                                                         |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Legal text           | Privacy, terms and cookies are marked draft, and security has no details. Get the text reviewed, edit `content/pages.ts`, then remove the draft flag (last argument `true`) |
| Blog                 | `/blog/[slug]` always returns 404. Choose Markdown files or a CMS, add posts under `content/blog/`, then list them on `/blog`                                               |
| Comparisons          | All four pages show the same checklist. Add claims only with a source and a date checked                                                                                    |
| Contact form         | Set `NEXT_PUBLIC_CONTACT_EMAIL`. To send without an email app, add a server route with validation and spam protection, and update the privacy text                          |
| Canonical URLs       | Add `alternates: { canonical: '/path' }` to each page's metadata                                                                                                            |
| Structured data      | Add JSON-LD for the organisation, and FAQ data where there is a real FAQ                                                                                                    |
| Sitemap              | Add the pages it leaves out to `app/sitemap.ts` once their content is final                                                                                                 |
| Analytics            | Pick a privacy-friendly tool, track sign-up clicks and contact use, and update the privacy and cookie pages                                                                 |
| Status and changelog | Both are placeholders. Link a real status service and list real releases, or remove the links                                                                               |

## Phase 5: launch

1. Format the code. `pnpm format:check` in CI fails on the site files: run `pnpm exec prettier --write apps/site` and commit that on its own.
2. Add tests: every navigation and footer link opens, and the home page has no sideways scroll at 390, 768 and 1440px.
3. Run Lighthouse (aim for 90 or more) and an accessibility audit.
4. Set the three environment variables for the live domain.
5. Remove `robots: { index: false, follow: false }` from `app/layout.tsx`. Do this last.
6. Deploy (`pnpm --filter @work/site build`, then `start`), then check the sitemap, social image, sign-in and sign-up links.

## Decisions needed from the owner

- Plans and prices.
- Which features and integrations may be advertised.
- Contact email and domain.
- Who reviews the legal and security text.
