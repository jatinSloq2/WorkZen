# Database

MySQL 8.4 (tested on MariaDB 10.11), Prisma migrations. Schema: `apps/api/prisma/schema.prisma`.

## Conventions

- snake_case tables and columns (`@map`). UUIDs as `CHAR(36)`.
- All timestamps are UTC. Dates are shown in the workspace time zone.
- `organization_id` on every company-owned table. Queries always filter on it.
- Soft delete for projects and issues (later phases).
- Emailed tokens are random; only the SHA-256 hash is stored.

## Tables so far

```mermaid
erDiagram
  users ||--o{ sessions : has
  users ||--o{ email_verifications : has
  users ||--o{ password_resets : has
  organizations ||--o{ organization_members : has
  users ||--o{ organization_members : "belongs via"
  organizations ||--o{ invitations : has
  organizations ||--o{ activity_logs : has
  users ||--o{ invitations : "invites / accepts"
  users ||--o{ activity_logs : "acts"
```

| Table                  | Phase | Notes                                                          |
| ---------------------- | ----- | -------------------------------------------------------------- |
| `users`                | 1     | Unique email                                                   |
| `sessions`             | 1     | Hashed token, revocable, 30 days                               |
| `email_verifications`  | 1     | Single use                                                     |
| `password_resets`      | 1     | Single use                                                     |
| `organizations`        | 2     | Unique `slug`, IANA `timezone`                                 |
| `organization_members` | 2     | `role` enum. Unique `(organization_id, user_id)`               |
| `invitations`          | 2     | Unique `token_hash`. `accepted_at`, `revoked_at`, `expires_at` |
| `activity_logs`        | 2     | Append-only. `metadata` JSON                                   |

## Phase 2 details

**organization_members.role:** `owner`, `admin`, `manager`, `team_lead`, `employee`, `viewer`. One owner per organization is enforced in the service layer with compare-and-set updates (MySQL has no partial unique index).

**invitations:** an invitation is "open" while `accepted_at` and `revoked_at` are null. Open and past `expires_at` shows as expired. A new invitation to the same address revokes the open one. The worker deletes invitations a week after they expire or are revoked.

**activity_logs:** `actor_id` is set to null if the user is deleted, so history survives. Resource types: `organization`, `member`, `invitation`.

Indexes worth knowing:

- `organization_members (organization_id, user_id)` unique, `(user_id)`, `(organization_id, role)`
- `invitations (token_hash)` unique, `(organization_id, email)`, `(organization_id, accepted_at, revoked_at)`, `(expires_at)`
- `activity_logs (organization_id, resource_type, resource_id, created_at)` named `activity_logs_org_resource_idx`, and `(organization_id, created_at)`

## Deleting

Deleting an organization cascades to members, invitations and the activity log. Deleting a user cascades to sessions, tokens and memberships, and nulls out their `actor_id` and invitation references. There is no delete endpoint yet; data deletion arrives with Phase 11.

## Planned (from project.md)

Departments and teams (3), projects (4), issues and workflows (5 and 6), collaboration (7), accountability (8), billing (12).
