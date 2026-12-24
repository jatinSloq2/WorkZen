# Design

This describes the site as built. Update it when the code changes.

## Direction

Neo-brutalism, bento grid, dark with lime and violet, and depth through motion. Dark is the default, with a light theme.

**Brand line:** Turn work into progress.

## Colour

Defined in `src/styles/tokens.css`. Use the variables, not hex values. The exceptions today are the 3D scene and the social image.

| Token            | Dark      | Light     | Use                      |
| ---------------- | --------- | --------- | ------------------------ |
| `--background`   | `#0b0d12` | `#f5f6f2` | Page                     |
| `--surface`      | `#12151d` | `#ffffff` | Panels                   |
| `--foreground`   | `#f4f6fa` | `#11150f` | Text, strong outlines    |
| `--primary`      | `#b6ff3b` | `#79d900` | Actions and active state |
| `--primary-text` | `#b6ff3b` | `#356100` | Lime used as text        |
| `--accent`       | `#a78bfa` | `#6a46d6` | Context, labels, blocked |
| `--line`         | `#2a2f3d` | `#c9cdc0` | Quiet borders            |

## Type

| Role                       | Font                                                 |
| -------------------------- | ---------------------------------------------------- |
| Headings                   | Bricolage Grotesque, weight 800 (class `display`)    |
| Body                       | Inter                                                |
| Section labels, small data | JetBrains Mono or the system monospace (`font-mono`) |

Sizes: `--text-display`, `--text-title` and `--text-body` in the tokens file. The hero and statement set their own larger sizes.

## Layout

- Content width 75rem (class `wrap`). The hero preview is wider.
- Space between sections: `--space-section`.
- Radius: 6px for controls, 14px for panels, 20px for the hero preview.
- Hard shadows (`--shadow-neo`) mark emphasis. Avoid soft blurred shadows.

## Building blocks

| Need                           | Use                                                       |
| ------------------------------ | --------------------------------------------------------- |
| Section with label and heading | `components/sections/section.tsx`                         |
| Feature or solution page       | `components/sections/page-kit.tsx`                        |
| Text page (legal, guides)      | `components/sections/article.tsx` with `content/pages.ts` |
| Button                         | classes `btn`, `btn btn-primary`                          |
| Card                           | class `panel`                                             |
| Screenshot                     | `components/ui/shot.tsx`                                  |

## Home page order

Set in `src/app/page.tsx`.

1. Hero with a self-playing preview and floating notes
2. Feature name strip
3. Statement
4. Problem
5. Feature bento
6. From backlog to done (walkthrough)
7. Try it (interactive dashboard)
8. Screens (sideways gallery)
9. More than a task list (stacking cards)
10. How it works (pinned)
11. A working day, and roles
12. Workload
13. Access and security
14. Scattered or connected, and what is included
15. Getting started
16. Use cases, pricing, FAQ, final call to action

## Motion

Scroll effects are set with `data-` attributes and run from `components/animations/reveal.tsx`, which lists them. Looping effects are in `styles/globals.css`.

| Effect              | Needs (width × height) |
| ------------------- | ---------------------- |
| Hero tilt           | 1024px wide            |
| How it works pinned | 1024 × 600             |
| Screens pinned      | 1024 × 560             |
| Stacking cards      | 1024 × 760             |
| Floating hero notes | 1360px wide            |

Rules:

- Everything must be readable without JavaScript and with reduced motion.
- Reduced motion switches animations off. Test with it both on and off.
- A pinned block must fit the window height it is enabled for.
- Anything that plays by itself needs a way to stop it.

## Screenshots

1. Save the image in `public/shots/`, 1600 × 1000.
2. Set `src` for it in `src/content/shots.ts`, for example `'/shots/board.png'`.

| File                                                                     | Screen                                                       |
| ------------------------------------------------------------------------ | ------------------------------------------------------------ |
| `backlog`, `board`, `issue`, `reports`                                   | Walkthrough (`reports` also in the stacking cards)           |
| `my-issues`, `workload`, `daily-updates`, `timesheet`, `inbox`, `search` | Screens gallery (`daily-updates` also in the stacking cards) |
| `blockers`, `time-off`                                                   | Stacking cards                                               |

Use demo data only. No real names, emails or client work. One image is used in both themes.

## Writing

- Plain words and short sentences. Say what the reader can do.
- Claim only what the product does.
- No made-up customers, numbers, testimonials, integrations or prices.
- The role list in `components/sections/control.tsx` copies `packages/shared/src/permissions.ts`. Change both together.
