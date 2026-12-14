# API reference

Base path `/api/v1`. All state-changing requests need an `Origin` header equal to `WEB_ORIGIN` (browsers send it).

## Response format

```json
{ "success": true, "data": {} }
{ "success": false, "code": "FORBIDDEN", "message": "...", "errors": { "field": ["..."] } }
```

`errors` appears on validation failures (422) and on conflicts tied to one field.

### Lists

List endpoints return `data: { items, page, pageSize, total }` and accept `page` (from 1) and `pageSize` (1 to 100, default 25).

### Error codes

| Status | Code                                       | Meaning                                                 |
| ------ | ------------------------------------------ | ------------------------------------------------------- |
| 400    | `INVALID_TOKEN`                            | Link or invitation is invalid, used, revoked or expired |
| 401    | `UNAUTHENTICATED`                          | No valid session                                        |
| 403    | `FORBIDDEN`                                | Role lacks the permission, or cannot act on this target |
| 403    | `ROLE_NOT_ASSIGNABLE`                      | You cannot grant that role                              |
| 403    | `SELF_ROLE_CHANGE`                         | You cannot change your own role                         |
| 403    | `INVITATION_EMAIL_MISMATCH`                | Signed in with a different address than the invitation  |
| 403    | `CSRF_ORIGIN`                              | Missing or foreign Origin                               |
| 404    | `ORGANIZATION_NOT_FOUND`                   | Unknown id, or you are not a member                     |
| 404    | `MEMBER_NOT_FOUND`, `INVITATION_NOT_FOUND` | Not in this organization                                |
| 409    | `SLUG_TAKEN`                               | Workspace address in use                                |
| 409    | `ALREADY_MEMBER`                           | Person is already in the workspace                      |
| 409    | `OWNER_MUST_TRANSFER`                      | The owner cannot leave without transferring ownership   |
| 409    | `CONFLICT`                                 | Someone changed it first; refresh and retry             |
| 422    | `VALIDATION_FAILED`                        | See `errors`                                            |
| 429    | `RATE_LIMITED`                             | Too many attempts                                       |

## Auth (Phase 1)

| Method and path                                 | Notes                                            |
| ----------------------------------------------- | ------------------------------------------------ |
| `POST /auth/register`                           | Same answer whether or not the email exists      |
| `POST /auth/verify-email`                       | Single use, 24 hours                             |
| `POST /auth/resend-verification`                | Replaces the previous link                       |
| `POST /auth/login`                              | Needs a confirmed email. Sets the session cookie |
| `POST /auth/logout`                             | Revokes the session                              |
| `GET`, `PATCH /auth/me`                         | Current user, update name                        |
| `POST /auth/forgot-password`, `/reset-password` | Single use, 1 hour. Signs out every device       |
| `POST /auth/change-password`                    | Signs out the other devices                      |

## Organizations (Phase 2)

All routes need a session. `:orgId` is the organization id.

| Method and path                      | Permission     | Notes                                                           |
| ------------------------------------ | -------------- | --------------------------------------------------------------- |
| `GET /organizations`                 | signed in      | Your workspaces, each with your `role` and `memberId`           |
| `POST /organizations`                | signed in      | `{ name, slug?, timezone? }`. You become the owner. 10 per hour |
| `GET /organizations/:orgId`          | member         | The workspace and your role                                     |
| `PATCH /organizations/:orgId`        | `org.settings` | `{ name?, timezone? }` (IANA zone). Logs what changed           |
| `GET /organizations/:orgId/overview` | member         | Counts. Invitations and activity only if you may see them       |

## Members

| Method and path                                                   | Permission                | Notes                                                                                                      |
| ----------------------------------------------------------------- | ------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `GET /organizations/:orgId/members`                               | `members.view`            | `q`, `role`, `sort` (`name`, `role`, `joined`), `order`. Emails and email search only for `members.manage` |
| `PATCH /organizations/:orgId/members/:memberId`                   | `members.manage`          | `{ role }`. See [permissions.md](permissions.md)                                                           |
| `DELETE /organizations/:orgId/members/:memberId`                  | self, or `members.manage` | Remove someone, or leave. Not the owner                                                                    |
| `POST /organizations/:orgId/members/:memberId/transfer-ownership` | `ownership.transfer`      | Owner becomes admin, target becomes owner                                                                  |

`:memberId` is the membership id (`MemberDto.id`), not the user id.

## Invitations

| Method and path                                     | Permission       | Notes                                                                                   |
| --------------------------------------------------- | ---------------- | --------------------------------------------------------------------------------------- |
| `GET /organizations/:orgId/invitations`             | `members.manage` | Open invitations, each `pending` or `expired`                                           |
| `POST /organizations/:orgId/invitations`            | `members.manage` | `{ email, role }`. Replaces an open one for the same address. 60 per hour per workspace |
| `POST /organizations/:orgId/invitations/:id/resend` | `members.manage` | New link and expiry. The old link stops working                                         |
| `DELETE /organizations/:orgId/invitations/:id`      | `members.manage` | Revoke                                                                                  |
| `POST /invitations/preview`                         | none             | `{ token }`. What the invitee is joining. 30 per hour per IP                            |
| `POST /invitations/accept`                          | signed in        | `{ token }`. Must be signed in as the invited address                                   |

Invitations are random, single use and expire after 7 days. Only a SHA-256 hash is stored.

## Activity log

| Method and path                      | Permission   | Notes                         |
| ------------------------------------ | ------------ | ----------------------------- |
| `GET /organizations/:orgId/activity` | `audit.read` | `action` filter. Newest first |

Actions: `organization.created`, `organization.updated`, `member.invited`, `invitation.resent`, `invitation.revoked`, `invitation.accepted`, `member.role_changed`, `member.removed`, `member.left`, `ownership.transferred`.
