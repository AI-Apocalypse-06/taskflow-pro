# TaskFlow Pro REST API

**Base URL (production):** `https://taskflow-verce.vercel.app/api`
**Base URL (local):** `http://localhost:5001/api`

## Conventions

- **Format:** all request and response bodies are JSON (`Content-Type: application/json`). The maximum body size is 1 MB.
- **Authentication:** every route except `/health` and `/auth/*` requires `Authorization: Bearer <Firebase ID token>`. The client gets this token from the Firebase Web SDK after the user signs in. The API checks it with the Firebase Admin SDK (`verifyIdToken(token, checkRevoked = true)`) and maps the token's `uid` to a row in `users`.
- **Errors:** errors return `{ "message": "…" }` with one of these status codes:

  | Status | Meaning |
  |---|---|
  | 400 | Validation failed |
  | 401 | Missing, invalid or expired token |
  | 403 | Signed in, but your role does not allow the action |
  | 404 | Not found, or not visible to you |
  | 409 | Conflict |
  | 413 | Request body too large |
  | 429 | Rate limited |
  | 500 | Server error (no internal details are returned) |

- **Rate limits** (per client IP):

  | Scope | Limit |
  |---|---|
  | All of `/api` | 200 requests / 15 min |
  | `/auth/session` | 30 requests / 15 min |
  | `/auth/legacy-login` | 10 failed attempts / 15 min |
  | `/auth/password-reset` | 5 requests / hour |

  Responses include the standard `RateLimit-*` headers.
- **Responses are never cached:** every response sends `Cache-Control: no-store`.
- **Project roles:** `owner`, `admin`, `editor`, `viewer`. In the tables below, ✔ means the role is allowed.

## Health

| Method | Path | Auth | Response |
|---|---|---|---|
| GET | `/health` | none | `200 { "status": "ok", "timestamp": "…" }` |

## Authentication `/auth`

| Method | Path | Body | Success | Errors |
|---|---|---|---|---|
| POST | `/auth/session` | `{ name? }` + Bearer token | `200 { user: { id, name, email, created_at } }`. Creates or links the PostgreSQL user for this Firebase identity | 401, 403 (unverified Google email linking to an existing account), 409 (email already linked to a different identity) |
| POST | `/auth/legacy-login` | `{ email, password }` | `200 { message }`. Checks a pre-Firebase bcrypt password, then creates or updates the matching Firebase account | 400, 401 |
| POST | `/auth/password-reset/prepare` | `{ email }` | `200 { message }`. The response is always the same, so it can't be used to discover which emails have accounts. For a legacy account that has no Firebase user yet, it creates one so Firebase can send the reset email | 400, 503 |

**Example: start a session**

```http
POST /api/auth/session HTTP/1.1
Host: taskflow-verce.vercel.app
Authorization: Bearer eyJhbGciOiJSUzI1NiIs…
Content-Type: application/json

{ "name": "Alex Rivera" }
```

```http
HTTP/1.1 200 OK
Content-Type: application/json; charset=utf-8

{ "user": { "id": 12, "name": "Alex Rivera", "email": "alex@example.com", "created_at": "2026-12-11T09:00:00.000Z" } }
```

## Users `/users`

| Method | Path | Body | Success | Errors |
|---|---|---|---|---|
| GET | `/users/me` | — | `200 { id, name, email, created_at }` | 401 |
| PUT | `/users/me` | `{ name (1–100), email }` | `200` updated user. The email must match the email in the Firebase token | 400, 409 |
| GET | `/users/me/export` | — | `200 { exportedAt, profile, projects, assignedTasks, comments }`, sent as a downloadable attachment | 401 |
| DELETE | `/users/me` | — | `204`. Deletes the user, any projects they own that have no other members, and their Firebase account | 409 (still owns shared projects) |
| GET | `/users` | — | `200 [{ id, name }]`: the users who share a project with you. Email addresses are not included | 401 |

## Projects `/projects`

| Method | Path | Body | Who | Success | Errors |
|---|---|---|---|---|---|
| GET | `/projects` | — | any member | `200 [{ id, name, description, role, task_count, … }]` | 401 |
| POST | `/projects` | `{ name (1–120), description? (≤5000) }` | any user | `201` project with `role: "owner"` | 400 |
| GET | `/projects/:projectId` | — | member | `200` project with your `role` | 400, 404 |
| PUT | `/projects/:projectId` | `{ name?, description? }` | owner, admin | `200` | 400, 404 |
| DELETE | `/projects/:projectId` | — | owner | `200 { deleted: true, id }`. Also deletes the project's tasks, comments, activity and invites | 404 |
| POST | `/projects/join` | `{ code (16–64) }` | any user | `201 { projectId, projectName, role }` | 400, 404 (invalid or expired code), 409 |
| POST | `/projects/:projectId/leave` | — | admin, editor, viewer | `200 { left: true }`. Your tasks in the project become unassigned | 400 (owner), 404 |
| POST | `/projects/:projectId/transfer-ownership` | `{ userId }` | owner | `200 { transferred, ownerId, yourRole: "admin" }`. Done in one transaction | 400, 404 |

### Join codes

| Method | Path | Body | Who | Success | Errors |
|---|---|---|---|---|---|
| GET | `/projects/:projectId/invite-code` | — | owner, admin | `200 { role, created_at, expires_at }` or `null` | 404 |
| POST | `/projects/:projectId/invite-code` | `{ role? }` | owner, admin (only the owner may issue `admin` codes) | `201 { code, role, expiresAt }`. The plaintext code appears only in this response. The database stores just its SHA-256 hash, and the code is valid for 7 days | 400, 403, 404 |
| DELETE | `/projects/:projectId/invite-code` | — | owner, admin | `200 { revoked: true }` | 404 |

### Members

| Method | Path | Body | Who | Success | Errors |
|---|---|---|---|---|---|
| GET | `/projects/:projectId/members` | — | member | `200 { projectId, role, members: [{ id, name, email, role, joined_at }] }` | 404 |
| POST | `/projects/:projectId/members` | `{ email, role? }` | owner, admin (only the owner may add admins) | `201 { id, name, email, role }` | 400, 403, 404, 409 |
| PUT | `/projects/:projectId/members/:userId` | `{ role }` | owner, admin (only the owner may change an admin, or make someone an admin) | `200 { id, role }` | 400, 403, 404 |
| DELETE | `/projects/:projectId/members/:userId` | — | owner, admin (only the owner may remove an admin) | `200 { removed: true, userId }`. The removed member's tasks become unassigned | 400, 403, 404 |

## Tasks

| Method | Path | Body | Who | Success | Errors |
|---|---|---|---|---|---|
| GET | `/projects/:projectId/tasks` | — | member | `200 [task + assignee_name]`, newest first | 404 |
| POST | `/projects/:projectId/tasks` | `{ title (3–120), description? (≤500), status?, priority?, due_date? (ISO 8601), assignee_id? }` | owner, admin, editor | `201` task | 400, 403, 404 |
| GET | `/tasks?project_id=` | — | member | `200` tasks across your projects, or for one project | 400 (non-integer `project_id`) |
| POST | `/tasks` | same as above, plus `project_id` (required) | owner, admin, editor | `201` | 400, 403, 404 |
| PUT | `/tasks/:id` | any subset of the task fields | owner, admin, editor | `200` updated task | 400, 403, 404 |
| DELETE | `/tasks/:id` | — | owner, admin, editor | `204` | 404 |
| GET | `/tasks/:id/comments` | — | member | `200 [{ id, body, created_at, user_id, author_name }]` | 404 |
| POST | `/tasks/:id/comments` | `{ body (1–2000) }` | owner, admin, editor | `201` comment | 400, 403, 404 |
| GET | `/tasks/:id/activity` | — | member | `200` the 50 most recent activity entries | 404 |

### Task field values

| Field | Allowed values |
|---|---|
| `status` | `todo`, `in_progress`, `done` |
| `priority` | `low`, `medium`, `high` |
| `assignee_id` | Must be the owner or a member of the task's project |

**Example: move a task**

```http
PUT /api/tasks/21 HTTP/1.1
Authorization: Bearer eyJhbGciOiJSUzI1NiIs…
Content-Type: application/json

{ "status": "done" }
```

`200` returns the updated task. The same request returns `403` for a viewer, and `404` for a user who can't see the task.
