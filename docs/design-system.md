# Design system

The spec is `DESIGN.md` (Neo-brutalism x Bento Grid x Dark Cyberpunk x Spatial UI). This page is how it is built, and where the build differs.

Tokens: `apps/web/src/styles/` (`tokens.css` motion, `themes.css` colours, `globals.css` Tailwind mapping). Never hardcode colours in components; use the token utilities.

## Themes

Dark is the default and the flagship. Light is equally complete. `next-themes` sets `data-theme` on `<html>` before paint; users choose Dark, Light or System from the account menu. A subtree can force a theme with `data-theme="dark"` (the sign-in brand panel does).

## Tokens and utilities

| Token (DESIGN.md)              | Utility                                                    |
| ------------------------------ | ---------------------------------------------------------- |
| Background                     | `bg-background`                                            |
| Surface / Elevated             | `bg-surface` / `bg-elevated`                               |
| Surface hover                  | `bg-hover` (also `bg-muted`)                               |
| Border / Strong                | `border-border` / `border-border-strong`                   |
| Text primary                   | `text-foreground`                                          |
| Text secondary                 | `text-muted-foreground`                                    |
| Text muted                     | `text-subtle`                                              |
| Primary accent                 | `bg-primary`, `text-primary-foreground`                    |
| Secondary accent               | `bg-accent`                                                |
| Success, Warning, Danger, Info | `text-success`, `text-warning`, `text-danger`, `text-info` |
| Link and active text           | `text-link`                                                |
| Focus ring                     | `--ring` (global `:focus-visible`)                         |

Radii: `rounded-button` 7, `rounded-input` 8, `rounded-card` 10, `rounded-dialog` 12, `rounded-panel` 14.
Hard shadows: `shadow-neo`, `shadow-neo-sm`, `shadow-neo-hover`.
Fonts: Inter (variable) and JetBrains Mono. Use `tabular-nums` for counts, dates and metrics.

## Differences from DESIGN.md

All to meet its own AA contrast rule or to keep it usable:

| Change                                  | Why                                                                                        |
| --------------------------------------- | ------------------------------------------------------------------------------------------ |
| Dark text-muted `#717C8D` to `#7E889A`  | Spec colour is 4.3:1 on Surface, below AA for body text                                    |
| Light text-muted `#737B70` to `#666E63` | 4.0 to 4.4:1 in the spec; AA now                                                           |
| Light warning `#A96A00` to `#9F6200`    | 4.43:1 in the spec; AA now                                                                 |
| Added `--divider`                       | Light-theme borders are near-black; rows and table lines need a lighter hairline           |
| Added `--link` (light `#2F6B00`)        | Lime fails as text on white; links and active labels use this                              |
| Light focus ring is violet              | Lime has no contrast on white                                                              |
| Dark hard shadow uses the border colour | A black shadow vanishes on near-black. DESIGN.md asks for a contrasting surface or outline |

## Where to use the neubrutalist treatment

Strong outline plus hard shadow is for important things only: primary and secondary buttons, dialogs, the sheet, toasts and menus (small shadow), and the one or two emphasised cards on a screen (`variant="neo"`). Everything else is a 1px border. Do not add it to every card.

## Components

```
components/ui          Progress, Button, Input, Textarea, Label, Card, Alert, Badge, Skeleton, Kbd, Avatar,
                       Select (+ SelectField), Combobox, Calendar, DatePicker, ScrollArea, Table,
                       Tooltip, Popover, DropdownMenu, Dialog, AlertDialog (ConfirmationDialog),
                       Sheet, Tabs, SearchInput, Pagination, DataTable, Toaster
components/layout      PageContainer, PageHeader, SectionHeader, BentoGrid, BentoCard, Stat,
                       EmptyState, LoadingState
features/teams         TeamCard, TeamFormDialog, AddTeamMemberDialog, MemberPicker, DepartmentsTab
features/people        SkillsInput, EditProfileDialog, CapacityCard
components/navigation  AppShell, SidebarContent, WorkspaceSwitcher, Topbar, Breadcrumbs, CommandPalette
components/logo.tsx    LogoMark, Logo
```

Not built yet because their features do not exist: IssueCard (the board, Phase 6), IssueDetailPanel, ProjectMembers, ProjectNavigation, ChartContainer, FilterDropdown (a labelled `SelectField` does the job for now), TableToolbar. `Sheet` is the base for the issue detail panel.

### Phase 6 components (Issue upgrades)
- `IssueCard` (board): compact card with key, title, type icon, priority, assignee avatar, labels, progress bar for epics
- `IssueDetailPanel` (Sheet): full issue view with description, custom fields, hierarchy tree (epic > story > subtask), subtasks, links, comments, activity
- `HierarchyTree`: collapsible tree view for epic children, drag-drop reorder
- `CustomFieldInput`: dynamic input per field type (text, number, date, select, multi-select, checkbox, person picker, link)
- `BulkActionBar`: appears when multiple issues selected; actions for status, assignee, priority, labels, due date, move, delete
- `CloneDialog`: title, include children checkbox (max 100)
- `MoveDialog`: project picker, shows new key preview
- `MergeDialog`: target issue picker, shows what transfers
- `TrashView`: list of deleted roots with deletedBy, childCount, daysLeft; restore/purge actions

### Phase 7 components (Workflow, Kanban, command palette)
- `BoardColumn`: column = status, WIP limit indicator, drag-drop zone
- `BoardIssueCard`: draggable issue card for board
- `CommandPalette`: ⌘K search for issues, projects, people, commands
- `WorkflowSettings`: status editor (order, category, icon, color, WIP), moves matrix, review/testing toggles

### Phase 8A components (Comments, reactions, attachments)
- `CommentThread`: comments with replies (one level), edit/delete own, moderate
- `ReactionPicker`: emoji picker on comments/issues
- `AttachmentUpload`: drag-drop zone, progress, file list with moderation

### Phase 8B components (Notifications)
- `NotificationInbox`: list with read/unread, mark read, read all
- `NotificationPreferences`: per-kind in-app/email, quiet hours, digest selector
- `UnreadBadge`: topbar badge with count, polls every minute + on focus

### Phase 9 components (Accountability & time)
- `ReviewPanel`: request/submit/decide, comment required for changes
- `BlockerBanner`: on issue, raise/resolve with blocking issue link
- `WorkLogForm`: log time, timer start/stop, admin correction
- `TimesheetGrid`: weekly grid per person
- `DailyUpdateForm`: write own, team feed view

### Phase 10 components (Holidays, time off, workload)
- `HolidayCalendar`: workspace + team calendars, CRUD + import
- `TimeOffRequest`: form with overlap check, approver assignment
- `WorkloadView`: week/month, bands with colors, assign-check advisory

### Phase 11 components (Search)
- `GlobalSearch`: ⌘K results with filters, ranking

### Phase 12A components (Reports)
- `ChartContainer`: wrapper for burndown, velocity, cumulative flow, cycle time, lead time

### Phase 12B components (Import/Export)
- `ImportWizard`: upload → map → preview → check → confirm → run → report
- `ExportButton`: CSV download with filters

### Phase 13A components (Security, admin)
- `TwoFactorEnroll`: QR code, recovery codes display
- `SessionManager`: list, revoke, revoke others
- `DataExport`: JSON download
- `AuditLogScreen`: filters, CSV export, retention settings

### Phase 13B components (Offboarding, 2FA reset)
- `OffboardingPreview`: issues, reviews, blockers, timer, time off, projects, teams, sessions
- `OffboardingDialog`: reassign issues/reviews, transfer projects, confirm
- `TwoFactorReset`: request/cancel, public cancel token

### Phase 14 components (Platform, custom roles, webhooks)
- `PlatformAdminDashboard`: org list, health, usage, audit
- `CustomRoleEditor`: clone preset, edit matrix, assign
- `WebhookManager`: org-level events, HMAC, retry, delivery log

Phase 3 screens use the bento grid for people-shaped content: teams are cards (the whole card is one link and one tab stop; "Your team" is a badge plus a tinted border, never colour alone), and a person's page is a bento of role, position, skills, teams and capacity. Lists that need sorting and paging (people, members, departments) stay tables.

### Building a screen

```tsx
<PageContainer>
  <PageHeader title="Members" description="..." actions={<Button>Invite</Button>} />
  <BentoGrid>
    <BentoCard span={8} title="..." variant="neo">
      ...
    </BentoCard>
    <BentoCard span={4}>...</BentoCard>
  </BentoGrid>
</PageContainer>
```

- `BentoCard` spans are out of 12 columns (3, 4, 6, 8, 12). Mix sizes; never make every card the same.
- Tables: `DataTable` with `caption`, server-side `sort`, a `loading` flag and an `empty` slot. Hide secondary columns with `hideBelow`.
- Every screen needs loading (`Skeleton`, `LoadingState`), empty (`EmptyState`) and error (message plus a retry button) states.
- Destructive or access-changing actions go through `ConfirmationDialog` with a specific confirm label ("Remove member").

### Navigation

`features/navigation/nav.ts` is the single list. Items for later phases show greyed out with a "coming soon" tooltip while `SHOW_UPCOMING_NAV` is true. Turn a feature on by setting `enabled: true`. Items with a `permission` are hidden from roles without it.

### Command palette

`Ctrl K` or `Cmd K`. Pages, actions (invite, create workspace, theme, sign out) and workspace switching today. Issue, project and member search are added with those features.

Phase 4 adds `ProjectCard` (progress bar, badges, one link), the project badges (status, priority and visibility always carry words, never colour alone), and `Progress` (a plain bar with `role=progressbar`; the number sits beside it). The project page is a bento: progress, people, milestones, about.

Phase 5 adds, in `features/issues`: `IssueStatusBadge`, `TypeIcon`, `IssuePriority` (icon and word), `LabelChip`, `AssigneeField`, `LabelsPicker`, `IssueFormDialog`, `LabelsDialog`, and the list, subtasks and links panels. Status, priority and overdue always carry words, never colour alone.

## shadcn/ui components

The primitives in `components/ui` follow the shadcn/ui pattern: Radix for behaviour and accessibility, Tailwind classes using our tokens for looks. No native controls are left in the screens.

| Need                       | Use                                                      | Notes                                                                                             |
| -------------------------- | -------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Pick one of a few options  | `SelectField`                                            | `options` array. An option with value `""` means "none", so forms and filters keep using `""`     |
| Custom layouts in a select | `Select`, `SelectTrigger`, `SelectContent`, `SelectItem` | The compound parts, for groups and labels                                                         |
| Pick from a long list      | `Combobox`                                               | Popover + Command with search. Used for time zones                                                |
| Pick a date                | `DatePicker`                                             | Calendar in a popover. The value is a plain `YYYY-MM-DD` string                                   |
| Multi-line text            | `Textarea`, `TextareaField`                              | Descriptions                                                                                      |
| Confirm a destructive act  | `ConfirmationDialog`                                     | Built on `AlertDialog`: cannot be dismissed by clicking outside, focus starts on Cancel           |
| Panel that scrolls         | `ScrollArea`                                             | Sidebar, command palette, member picker, tables. `viewportClassName` sets a max height            |
| Tables                     | `Table*` or `DataTable`                                  | `DataTable` adds sorting, loading rows and the empty state; it scrolls sideways in a `ScrollArea` |

**Scrollbars.** One look everywhere: a slim 12px track, a thumb with the strong border colour, and the lime accent while it is dragged. The page and plain overflow areas (dialogs, for example) get it from `globals.css` (WebKit pseudo-elements, and `scrollbar-width` and `scrollbar-color` in Firefox). `ScrollArea` draws the same scrollbar for panels. Firefox cannot show the lime drag colour or the outline; that is a browser limit.

**Forms.** `react-hook-form` fields that are not plain inputs (select, combobox) use `watch` and `setValue(..., { shouldDirty: true })`.

## Accessibility

- Visible focus ring on everything (global rule). Skip link to `#main`.
- State is never colour alone: badges carry text, alerts carry icons, allowed and not allowed carry different icons with labels.
- Tables have captions, sortable headers use `aria-sort`.
- Dialogs, alert dialogs, selects, menus, popovers and tooltips are Radix primitives (focus trap, Escape, arrow-key navigation, ARIA). The select list works with type-ahead.
- `prefers-reduced-motion` shortens all animation and transitions.
- Touch targets grow to 44px on small screens for buttons and inputs.

## Not verified yet

The screens were built and type-checked but not looked at in a browser, and contrast was checked by calculation. Walk through dark and light on desktop and a phone-width window, then fix spacing and any low-contrast pairings you spot.
