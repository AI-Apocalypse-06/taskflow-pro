# TaskFlow Pro database schema

PostgreSQL 16 (production database hosted on Neon). The schema is in [`server/schema.sql`](../server/schema.sql), and changes to existing databases are in [`server/migrations/`](../server/migrations).

## ER diagram

```mermaid
erDiagram
    users ||--o{ projects : "owns (user_id)"
    users ||--o{ project_members : "is member"
    projects ||--o{ project_members : "has members"
    projects ||--o| project_invites : "has active join code"
    projects ||--o{ tasks : contains
    users |o--o{ tasks : "assigned to (assignee_id)"
    tasks ||--o{ task_comments : has
    users |o--o{ task_comments : writes
    projects ||--o{ task_activity : logs
    users |o--o{ task_activity : performs

    users {
        SERIAL id PK
        VARCHAR(100) name
        VARCHAR(255) email UK
        TEXT password_hash "legacy only, nullable"
        TEXT firebase_uid UK "partial unique"
        TIMESTAMPTZ created_at
    }
    projects {
        SERIAL id PK
        INTEGER user_id FK "owner"
        VARCHAR(120) name
        TEXT description
        TIMESTAMPTZ created_at
        TIMESTAMPTZ updated_at
    }
    project_members {
        INTEGER project_id PK,FK
        INTEGER user_id PK,FK
        VARCHAR(20) role "admin|editor|viewer"
        INTEGER added_by FK
        TIMESTAMPTZ created_at
    }
    project_invites {
        INTEGER project_id PK,FK
        CHAR(64) code_hash UK "SHA-256"
        VARCHAR(20) role
        INTEGER created_by FK
        TIMESTAMPTZ created_at
        TIMESTAMPTZ expires_at
    }
    tasks {
        SERIAL id PK
        INTEGER project_id FK
        INTEGER assignee_id FK "nullable"
        VARCHAR(150) title
        TEXT description
        VARCHAR(20) status "todo|in_progress|done"
        VARCHAR(20) priority "low|medium|high"
        DATE due_date
        TIMESTAMPTZ created_at
        TIMESTAMPTZ updated_at
    }
    task_comments {
        BIGSERIAL id PK
        INTEGER task_id FK
        INTEGER user_id FK "nullable"
        TEXT body "1-2000 chars"
        TIMESTAMPTZ created_at
    }
    task_activity {
        BIGSERIAL id PK
        INTEGER project_id FK
        INTEGER task_id "no FK, keeps history"
        INTEGER user_id FK "nullable"
        VARCHAR(40) action
        VARCHAR(500) details
        TIMESTAMPTZ created_at
    }
```

GitHub renders Mermaid diagrams. To get an image for the report, paste the block into <https://mermaid.live> and export it as PNG or SVG.

## Relationships and integrity rules

### What happens when a row is deleted

| Foreign key | On delete | Why |
|---|---|---|
| `projects.user_id → users` | CASCADE | A project can't exist without an owner. The API refuses to delete an account while that user still owns projects with other members. |
| `project_members.(project_id, user_id)` | CASCADE | A membership is meaningless once its project or user is gone. |
| `project_invites.project_id` | CASCADE | Join codes are removed along with their project. |
| `tasks.project_id` | CASCADE | Tasks belong to exactly one project. |
| `tasks.assignee_id` | SET NULL | The task survives, and becomes unassigned, when its assignee's account is deleted. |
| `task_comments.task_id` | CASCADE | Comments are removed with their task. |
| `task_comments.user_id` | SET NULL | The comment stays and shows as "Former member". |
| `task_activity.project_id` | CASCADE | The audit trail is removed with its project. |

### Other constraints and design choices

- **CHECK constraints** restrict `status`, `priority` and `role` to their allowed values, and keep comment length between 1 and 2000 characters.
- **Normalisation (3NF):** every non-key column depends only on its own table's key. Users, projects and memberships are separate tables, and a user–project relationship is many-to-many through `project_members`.
- **No foreign key on `task_activity.task_id`:** this is deliberate. A "deleted" activity entry must outlive the task it describes.
- **Where the owner is stored:** the owner lives in `projects.user_id` rather than in `project_members`. Every project therefore has exactly one owner, enforced by `NOT NULL`. Transferring ownership is one transaction: the new owner's member row is deleted, `projects.user_id` is updated, and the old owner is inserted as an admin.
- **Indexes:** every foreign key used in lookups is indexed. `(task_id, created_at)` is indexed for comments and activity. `firebase_uid` has a partial unique index.

## CRUD and SQL-injection protection

- **Every query is parameterised.** All queries go through `pg` with `$1…$n` placeholders, so user input never becomes part of the SQL text. The test suite checks this.
- **Writes that touch more than one table run in a transaction.** This applies to account linking, member removal (the member row is deleted and their tasks are unassigned), ownership transfer and account deletion. Each one uses `BEGIN` / `COMMIT` / `ROLLBACK` on a single pooled client.
- **Authorisation is enforced inside the SQL**, as well as in route code. For example, `UPDATE tasks … WHERE … role IN ('admin','editor')` means a mistake in the route code can't grant extra access.
