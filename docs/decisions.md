# Decisions

Short records of choices that are not obvious from the code. Plan-level decisions are in `project.md` section 2.

## Phase 0 and 1

- **Prisma without its native engine.** `engineType = "client"` with the MariaDB driver adapter (works for MySQL). To go back to the standard engine, remove that line and the adapter in `src/lib/prisma.ts`.
- **Express 5**, so async route errors need no wrapper.
- **Email must be confirmed before sign-in.** A password reset also confirms the email.
- **Sessions are random tokens in a cookie, hashed in the database.** Revocable at once.

## Phase 2

- **Tenant ids in the URL are organization ids, not slugs.** The slug is for people and web URLs (`/w/<slug>`); the API stays unambiguous.
- **Strangers get 404, not 403.** Organization ids reveal nothing about who exists.
- **One owner, moved by transfer only.** No role change or invitation can grant owner. The owner cannot leave or be removed. This keeps "an organization always keeps one owner" true without a database constraint.
- **Admins cannot manage admins.** The plan says only the owner grants admin; we extend that to changing and removing admins and to their invitations.
- **No self role change.** Prevents lockouts and self-promotion.
- **Invitations are bound to an email address.** The signed-in account must own the address. A forwarded link is useless to anyone else. Sign-in already requires a confirmed email, so the address is proven.
- **One open invitation per address.** Inviting again replaces the old link. Expired invitations stay visible so they can be resent.
- **Invitation preview is public.** Possessing the token is the credential; it shows the workspace name, role and invited address only.
- **Emails hidden from people who cannot manage members**, including in search, so the search box cannot be used to find addresses.
- **Slug is generated and immutable for now.** Changing it would break links and bookmarks; a rename with redirects can come later.
- **Audit entries are written in the caller's transaction.** If the change rolls back, so does its log line.
- **Permission order differs slightly from the plan** in one place: for routes with a body, validation runs before the permission check, as the plan's request path says. Validation errors therefore reach people who would later get a 403; they reveal nothing beyond the schema.
- **Hand-written migration** (`20261213000000_organizations_and_permissions`), same reason as Phase 0. See `development.md`.

## Phase 3

- **Skills are a table**, not a column on the profile, so they can be searched and filtered with an index. This adds `employee_skills` to the plan's table list.
- **Roles and team roles are separate.** The workspace role says what you may do anywhere; the team role (`lead`, `member`) says who runs a team. Leading needs both. Only owner, admin and team lead roles may lead, and losing that role ends it immediately.
- **No second layer of permissions for team leads on creation.** Team leads cannot create or delete teams (the plan only gives them "own team"). Appointing leads is an owner and admin job, so a lead cannot hand their team to someone else.
- **Capacity is set by managers, not by the person.** The plan did not say. Letting people set their own would make the later workload warnings easy to game. Managers can view; changing it is for owners, admins and the team's lead. Revisit in Phase 9 when workload exists.
- **Capacity history, not a single number.** Rows with effective dates mean past utilization stays explainable after someone's hours change. An entry dated in the future is a scheduled change.
- **Departments are optional and flat.** No nesting. Deleting one keeps its teams and people. Capped at 100 so select boxes never need paging.
- **A "People" page was added** beside Teams. DESIGN.md's sidebar does not list it, but the plan's "people and teams" module needs somewhere to show profiles. It is a single nav constant to remove.
- **Reporting lines cannot loop.** Setting a manager walks up the chain first. The plan says nothing; a loop would break any future "everyone under this manager" query.
- **Viewers cannot edit even their own profile**, matching their read-only role.
- **Hand-written migration** (`20261214000000_teams_and_people`), same reason as Phase 0. Applied to a fresh MariaDB 10.11 database in the tests.

## Phase 4

- **Owner and manager are separate.** The plan lists both. The owner is accountable and the manager runs it day to day. Both are optional to fill in after creation (the creator owns it by default). A manager's "own" scope covers both roles.
- **Private means 404, not 403.** A forbidden answer would confirm the project exists. Roles that can never edit still get 403 on writes for every id, so nothing leaks.
- **Team membership grants visibility.** Assigning a team to a project makes its members part of the project, including for a private one, and the access follows the team as it changes.
- **Nobody can orphan a project.** Removing a person, or moving them to a role that cannot run projects, is refused while they own or manage a live project. The alternative (silently leaving it ownerless) breaks the plan's rule that all work has an owner.
- **No separate project roles.** Project members are just members. Review and approval duties arrive with issues and are per issue.
- **Archive instead of delete.** See `docs/database.md`.
- **Milestones, not issue progress, for now.** The overview's progress bar counts milestones. Issue counts join it in Phase 5. Tabs for Issues, Board, Timeline and Activity from the plan arrive with their features; this phase has Overview, Members and Settings.
- **Defaults.** New projects are public and active. Public suits most teams; choose private deliberately.
- **Hand-written migration** (`20261215000000_projects`), applied to a fresh MariaDB 10.11 database in the tests.

## Web

- **One shell, many pages.** `(app)/layout.tsx` gates on the session; `AppShell` renders navigation once.
- **Workspace routes live under `/w/<slug>`** so they never collide with `/login`, `/profile` and friends.
- **Native `<select>`** for roles, time zones and filters: accessible everywhere and keyboard friendly, styled to match inputs.
- **Not-yet-built navigation is shown greyed out**, not hidden, so the target structure from DESIGN.md is visible while building. One constant turns it off.
