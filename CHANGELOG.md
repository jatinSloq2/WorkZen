# Changelog

## UI pass: shadcn/ui components and scrollbars

- Native `<select>` replaced by the shadcn/ui `Select` (Radix) in every screen, through `SelectField`. Time zones use a searchable `Combobox`.
- The native date input in the capacity card is now a `DatePicker` (calendar in a popover).
- Descriptions use `Textarea`. Confirmations use `AlertDialog`. Avatar uses Radix Avatar and can show a picture later. `DataTable` is built on shadcn `Table` primitives.
- One custom scrollbar for the whole app (global styles plus `ScrollArea` for panels): sidebar, command palette, member picker and wide tables.
- New dependencies in `apps/web`: `@radix-ui/react-select`, `@radix-ui/react-scroll-area`, `@radix-ui/react-alert-dialog`, `@radix-ui/react-avatar`, `react-day-picker` (v9). Run `pnpm install` after unzipping.

## Phase 3: teams and people

- Departments, teams and team membership. A person can be in several teams; a team can have several leads (at most 5).
- A team lead runs only the teams they lead: description and ordinary members, nothing else. Owners and admins do the rest. Losing the lead-capable role ends leadership at once.
- Employee profiles: designation, skills, department and reporting manager (loops refused). People edit their own designation and skills.
- Weekly capacity with effective dates and scheduled changes, set by owners, admins and a team's lead.
- People directory with search and filters by team, department and skill; person pages; Teams page with Departments tab.
- Tenant integrity enforced by composite foreign keys, with tests that go around the API to prove it.
- Permission matrix extended and tested; activity log covers every new action; overview shows team counts.
- Docs updated.

## Phase 2: organizations and permissions

- Workspaces: create, switch, settings (name, time zone), overview.
- Members: list with search, filter, sort and paging; change role; remove; leave; transfer ownership.
- Invitations: invite, resend, revoke, preview, accept. Single use, 7 days, bound to the invited email.
- Roles and permission matrix in `@work/shared`, enforced by the API, tested against the plan.
- Activity log written in the same transaction as each change, with a screen for owners and admins.
- Tenant isolation tests: every organization route refuses the other tenant.
- Workzen design system applied: tokens, dark and light themes, bento overview, sidebar shell, command palette, new component set.
- Documentation in `docs/`.

## Phase 0 and 1

Monorepo, Docker services, CI, accounts, sessions, email verification, password reset.
