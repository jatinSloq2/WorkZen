# Workhuddle SEO

## Keyword map (one main page per intent; no volumes measured yet)

| Keyword | Page |
| --- | --- |
| team project management software | / and /features/project-management |
| task management software for teams | /features/task-management |
| team collaboration tool | /features/team-collaboration |
| workflow management software | /features/workflow-management |
| team workload management | /features/team-workload |
| task ownership, accountability | /features/accountability |
| project reporting | /features/analytics |
| issue tracking software | /features/issue-tracking |
| Jira / Linear / Asana / Trello alternative | /compare/workhuddle-vs-* |
| Jira alternatives for small teams | /blog/jira-alternatives-for-small-teams |
| how to choose project management software | /blog/how-to-choose-project-management-software |
| Kanban vs Scrum | /blog/kanban-vs-scrum |
| project management templates | /templates |
| project management glossary | /glossary |
| for startups, agencies, marketing and others | /solutions/* |

## Keyword types (themes only, check demand before acting)

| Type | Examples | Where |
| --- | --- | --- |
| Primary | team project management software | / |
| Secondary | project tracking, work management | /features/project-management, /features/analytics |
| Long-tail | task management for remote teams, project management for startups | /solutions/* |
| Informational | Kanban vs Scrum, how to write a task brief | /blog/*, /guides |
| Commercial | how to choose project management software | /blog/* |
| Transactional | project management tool pricing, demo | /pricing, /demo |
| Competitor | Jira alternative, Linear alternative | /compare/* |

## Publishing an article
1. Add it to `allPosts` in `src/content/library.ts` and give it a topic in `postInfo` (`content/meta.ts`).
2. Optional settings (draft, noindex, dates, cover, related) go in `content/post-meta.ts`.
3. Add its feature links in `content/links.ts`.

## Launch steps
1. Set `NEXT_PUBLIC_SITE_URL` to the real domain and `NEXT_PUBLIC_ALLOW_INDEXING=true`, then rebuild.
2. Verify the domain in Google Search Console and Bing Webmaster Tools.
3. Submit `/sitemap.xml`.
4. Test structured data with Google's Rich Results Test, and speed with PageSpeed Insights.

## After launch
- Week 2: check indexing in Search Console.
- Monthly: improve pages ranking in positions 8 to 20; publish two useful articles.
- Earn links: product directories, review sites, founder posts, partner pages. Never buy links or reviews.
- Re-check competitor facts every quarter.
