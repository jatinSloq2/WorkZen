# SEO Phase 2, 25 December 2026 (apps/site only)

## Validation actually run (on the changed code)
| Check | Result |
|---|---|
| `tsc --noEmit` | exit 0 |
| `next build` with `.env.production` | exit 0, shared first-load JS 103 kB |
| Local crawl of `next start` | 64 URLs, 59 in sitemap with no duplicates |
| Status codes | 404 for unknown pages, 308 for trailing slash and old compare URLs, 307 for login/signup |
| Canonical, H1, noindex, img alt, anchors, duplicate titles/descriptions | no failures on crawled HTML pages |
| JSON-LD | parses as JSON (not checked in Google Rich Results Test) |
| robots.txt | allows site, blocks `/api/`, correct sitemap URL |
| RSS | parses as XML |

## Findings and fixes
- **Critical:** the live site's canonical and Open Graph URLs point to `workzen-site...`. Fixed by `.env.production`.
- Visitors saw "Screenshot coming soon" and file paths. Removed; titled frames remain.
- Homepage title and description now name the product category.
- Pricing: added what is included, billing notice and FAQ. No prices or limits invented; the code has no plan or billing logic.
- Three short articles gained worked examples; all articles have their own descriptions. `updated` set only on the three with new body text.
- Comparisons index gained a checklist. Two short descriptions rewritten.

## Content audit (still thin)
`/integrations`, `/roadmap`, `/features`, `/solutions`, `/blog` indexes, `/demo`, `/brand`, `/site-map` are short. Add text only when there is something real to say.
`/changelog` and `/status` stay noindex until they have genuine content.

## Keyword intent
- Home: brand + team project and task management software.
- Features: capability ("task management software"). Solutions: audience ("task management for startups").
- `/compare/*`: head-to-head with one tool. Jira alternatives article: broader shortlist.
- Watch in Search Console: home, `/features/project-management` and `/solutions/software-development` share "project management".

## Performance
Fonts are self-hosted. LCP, INP, CLS and mobile layout were **not measured**; run PageSpeed Insights on the live URL after deploy.

## Remaining
- 10 screenshots (see `public/shots/README.md`, `content/shots.ts`).
- True publish dates and authors (`content/post-meta.ts`).
- Real prices.
- Custom domain (recommended before building links); then update `.env.production`.
- Manual review: privacy, terms, comparison facts.

## Launch checklist
1. In Cloudflare build variables (and any `.env.local`), remove or correct `NEXT_PUBLIC_SITE_URL`: they override `.env.production`.
2. Build and deploy the site.
3. View source on the live home page: no `workzen`.
4. Open `/sitemap.xml` and `/robots.txt`.
5. Add the site in Google Search Console, verify, submit the sitemap. Same in Bing.

Code checks do not guarantee indexing or ranking; only the search engines decide that.
