# Workzen site blueprint

## Design plan
- Colour: the app's tokens (`src/styles/tokens.css`). Lime means action, violet means context. Paper sections break up the dark.
- Type: Inter for display and body, JetBrains Mono only inside product previews.
- Layout: left-aligned, 12 columns, 1200px max. Hard shadows only on CTAs and one emphasised panel per screen.
- Signature: one task card that moves through Plan, Assign, Execute and Review as you scroll. Everything else stays quiet.
- 3D: the floating workspace in the hero only. HTML preview first, WebGL loaded later; static on mobile, reduced motion or no WebGL.

## Homepage (in order) and owner folder
| Section | Folder |
|---|---|
| Announcement, navigation | navigation |
| Hero with self-playing preview | hero |
| Feature ribbon, statement, problem | sections |
| Feature bento (8 cards) | bento |
| Backlog-to-done walkthrough (screenshots) | sections |
| Interactive demo | product-preview |
| Screen gallery, stacked tour (screenshots) | sections |
| Workflow, day, workload | sections |
| Access and security, comparison, getting started | sections |
| Use cases, pricing, FAQ, final CTA | sections |
| Footer | footer |

## Motion and screenshots
- Scroll motion is set with data attributes, listed in `components/animations/reveal.tsx`. All of it is off with reduced motion.
- Screenshots are listed in `content/shots.ts`; files go in `public/shots/`.
- Integrations and testimonials are left out until there are real ones.

## Navigation and footer
Product (features), Solutions, Resources, Pricing, Company (about, contact); Sign in and Get started. Footer: Product, Solutions, Resources, Company, Legal. Only link to routes that exist.

## Phases
1. Blueprint (this).
2. Navigation, footer, homepage. Adds `three`, `@react-three/fiber`, `gsap`. Browser checks at 390, 768 and 1440px.
3. Feature, solution and pricing pages.
4. Resources, comparisons, legal, SEO (sitemap, robots, Open Graph), forms, analytics.

## Needs confirming before publishing
- Which features and integrations the product really supports.
- Plans and prices.
- Legal and security text, and any customer proof. Never invented.
