# SEO work, December 2026

Scope: the website (`apps/site`) only. No backend, database, new packages or external services.
Not built or type checked: the changes were written and checked by reading the code.

## Audit findings

Already in place: per-page titles, descriptions, canonicals, Open Graph and Twitter tags, sitemap,
robots.txt, Organization, WebSite, SoftwareApplication, FAQ and breadcrumb data, a custom 404,
static feature, solution, comparison and blog pages, and an indexing switch.

Found:
- Every blog post was listed twice in the sitemap.
- Comparison page titles repeated the brand name.
- Feature and solution descriptions were very short.
- Status and changelog have no real content yet but were indexable.
- No RSS feed, no draft or noindex setting for articles, no breadcrumbs on articles.
- Blog pages showed two overlapping "related" blocks.

## Changes
- Fixed all of the above.
- One shared site and metadata config in `lib/seo/meta.ts`.
- Article settings in `content/post-meta.ts`; feed at `/rss.xml`.
- Internal links: features to solutions and articles, articles to features, comparisons to pricing.

## New files
`app/rss.xml/route.ts`, `content/post-meta.ts`, `content/links.ts`,
`components/sections/read-next.tsx`, `docs/SEO-REPORT.md`

## Still open
- Pricing, changelog and status need real content.
- No ClickUp comparison: it needs checked facts first.
- Project planning and team performance pages were not added, to avoid competing with
  project management and analytics.
- Articles have no publish dates or named authors. Add true ones in `post-meta.ts`.
- Analytics and Search Console were left out (they need external setup).
- Performance, mobile layout, status codes and valid output still need checking on a running site.

## Before launch
Set `NEXT_PUBLIC_SITE_URL` to the real domain and `NEXT_PUBLIC_ALLOW_INDEXING=true`.
Until then every page stays hidden from search engines.
