# Changelog

## Phase 5: issues

- Issues with a per-project number (WEB-12), type, priority, assignee, reviewer, reporter, start and due dates, estimate, labels and description. Numbers come from a locked per-project counter, so two issues created at once never share one (tested with 12 parallel creates).
- Default issue types (Task, Bug, Feature, Improvement) and the default workflow (Backlog, To Do, In Progress, In Review, Testing, Done) are stored as data, seeded for new workspaces and backfilled by the migration.
- Subtasks (one level), related and blocking links (loops refused), workspace labels.
- Assigning follows the plan: owners and admins anyone, managers within projects they belong to, team leads within their teams, employees themselves only. Assignees and reviewers must be able to see the project.
- Issues take their visibility from `visibleProjects`. Private-project issues return 404 everywhere, including links.
- Soft delete (issue and subtasks); numbers are never reused. Archived projects make their issues read-only.
- Screens: Issues, My issues, issue detail, a project Issues tab, issue progress on the project overview, real "My work" on the workspace overview.
- 43 new API tests (181 total). Docs updated.

## Phase 5: issues

- Issues with per-project numbers (`WEB-12`) that never collide, types, default workflow statuses, priority, assignee, reviewer, reporter, dates, estimate, labels, one-level subtasks and blocks/related links.
- Assignment follows the permission table; private-project issues are 404 to non-members everywhere.
- Soft delete, activity log entries, issue lists with filters, My issues, issue detail page, project Issues tab and issue progress.
- 43 new API tests, including concurrent numbering and tenant isolation.

## Phase 5: issues

- Issues with a safe per-project number (`WEB-12`), type, priority, reporter, optional assignee and reviewer, start and due dates, estimate, labels and a description. Numbers come from a locked counter, so issues created at the same moment never share one; deleted numbers are not reused.
- Every workspace gets four issue types and the default workflow (Backlog, To Do, In Progress, In Review, Testing, Done) as data; existing workspaces are backfilled by the migration.
- Assigning follows the plan: owners and admins anyone, managers within their projects, team leads within their teams, employees themselves. Assignees and reviewers must be able to see the project.
- Subtasks (one level), related and blocking links (loops refused), workspace labels with colours.
- Soft delete with subtasks; the activity log records creates, edits, every assignment (from and to), links and labels.
- Issues take their visibility from `visibleProjects`: private-project issues are 404 for non-members everywhere, including links and counts.
- Screens: Issues and My issues lists with filters and sorting, issue detail with inline editing, project Issues tab, issue progress on the project overview, My work on the workspace overview.
- Status changes are not in this phase; they arrive with the workflow and board in Phase 6.
- 43 new API tests including tenant isolation written straight to the database.

## Phase 5: issues

- Issues with a project-scoped number (`WZ-12`) that two simultaneous creations can never share, checked by a parallel test. Types (Task, Bug, Feature, Improvement), priority, assignee, reviewer, start and due dates, hour estimate, description and labels.
- Default workflow and statuses (Backlog, To Do, In Progress, In Review, Testing, Done) stored as data; new issues start in Backlog or To Do. Existing workspaces are backfilled by the migration.
- Assignment follows the plan: owners and admins anyone, managers within their projects, team leads within their teams, employees themselves. Assignees and reviewers must be able to see the project.
- Subtasks (one level), related and blocking links (loops refused), soft delete.
- Issues inherit project visibility through one shared filter; private projects' issues return 404 to non-members, including through links.
- Labels: create, rename, recolour, delete.
- Screens: Issues, My issues, issue detail, an Issues tab on each project, real issue progress on the project overview, and My work on the workspace overview.
- Project cards and detail now report issue counts.
- 43 new API tests, including database-level tenant checks. Docs updated.

## Phase 4: projects

- Projects with a unique, permanent key, owner, optional manager, status, priority, dates and description. Created by owners, admins and managers; a manager edits and archives only projects they run.
- Public or private visibility. Private projects are visible to their owner, manager, members, assigned teams, and workspace owners and admins; everyone else gets 404. One shared rule (`visibleProjects`) for every present and future query.
- Direct members and assigned teams. Team membership follows the team as it changes.
- Milestones with due dates, completion and overdue flags, shown with a progress bar.
- Archive and restore; archived projects are read-only and leave the default list.
- Nobody who owns or manages a live project can be removed or moved to a role that cannot run projects.
- Projects list and project pages (Overview, Members, Settings); the workspace overview shows project counts and recent projects, respecting visibility.
- Tenant integrity enforced by composite foreign keys, with tests that write straight to the database. 22 new API tests.
- Docs updated.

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
