# TaskFlow Pro: QA Audit against the UDE5007CM Coursework Brief

**Date:** 11 Dec 2026  
**Scope:** `client/` and `server/` source, `schema.sql` and migrations, the automated tests, the deployed API (`https://taskflow-verce.vercel.app/api`) and the client UI served locally.  
**Not covered:** signed-in flows against the real Firebase/Postgres backend. I had no test account, and the local `.env` cannot start the API (see M4).

---

## 0. Fix status (updated 11 Dec 2026)

| ID | Issue | Status |
|---|---|---|
| H1 | Admins couldn't edit or delete tasks | ✅ Fixed (`tasks.js`). Integration test passes |
| H2 | Removed members kept access to tasks assigned to them | ✅ Fixed. The assignee-only access paths are removed, and removing a member clears their assignments in a transaction. Integration test passes |
| H3 | Admins could manage other admins | ✅ Fixed. Only the owner can grant, change or remove the Admin role, or issue admin join codes. The UI hides these options from admins |
| H4 | Unauthenticated password-reset endpoint could disable legacy passwords | ✅ Fixed. It no longer clears `password_hash`, only prepares legacy accounts, and never links an unverified pre-existing Firebase account |
| H5 | Rate limiting | ⚠️ Partly fixed. Added `trust proxy`, a `/auth/session` limiter, and removed the unused limiter. The in-memory store is still per-instance on serverless, so describe this as a limitation in report §3/§6 |
| H6 | Firebase hashing and JWT at the viva | ℹ️ Nothing to fix in code. Justify the choice in report §6(c) |
| M1 | No Terms of Service or Privacy Policy | ✅ Added `client/terms.html` and `client/privacy.html`, a consent checkbox on Register (also enforced for Google registration), and links on the auth screen and profile. **Fill in your contact email in both pages** |
| M2 | Missing account and project lifecycle features | ✅ Added: delete account, data export, leave project, transfer ownership, and a delete-project button |
| M3 | Schema hygiene | ✅ Removed the unused `password_reset_tokens` table (migration `20261211_drop_password_reset_tokens.sql`) and documented the `task_activity` design |
| M4 | Stale `.env` | ✅ Removed the JWT keys and added Firebase keys. **You still need to paste `FIREBASE_SERVICE_ACCOUNT_JSON`** |
| M5 | Demo mode visible in production | ✅ Shown only on localhost and LAN addresses. Dead mock routes removed |
| M6 | npm audit | ⚠️ Not fixed. Transitive through `firebase-admin`; document it |
| M7 | Client CSP too broad | ✅ `connect-src` is restricted to the API, Firebase and `localhost:5001` |
| M8 | Minor API issues | ✅ A non-integer `project_id` returns 400, `POST /tasks` requires `project_id`, and malformed JSON gets a generic 400 |
| M9 | Icon-only buttons without labels | ✅ `aria-label`s added. Client `minlength`/`maxlength` now match the server |
| C2 | Test suite broken | ✅ Rewritten: 13 unit tests plus 10 PostgreSQL integration tests. **23/23 pass** against PostgreSQL 16 |
| C3 | Missing documentation | ✅ Added `README.md` (installation and user guide), `docs/API.md` and `docs/DATABASE.md` (ER diagram). ❌ **The technical report is still yours to write** |
| C1 | No git repository | ❌ **Still open.** Push to GitHub with real history |
| C4 | Live client URL unverified | ❌ **Still open.** Confirm the URL, `CLIENT_ORIGIN` and Firebase authorized domains, then redeploy both projects and apply the migration to Neon |

## 1. Verdict

The application itself is solid. The SQL is parameterised, inputs are validated, Helmet and CORS are set up properly, role-based access exists and XSS is handled. **But the submission is not ready**, for four reasons:

1. There is **no git repository**, so there is no commit history. That history is a required deliverable and is shown live at the viva.
2. **All 13 automated tests fail.**
3. Several **required deliverables are missing**: ER diagram, API docs, user guide and technical report.
4. A **real authorisation bug** stops Admins from editing or deleting tasks, and removed members keep access to tasks assigned to them.

There is also no Terms of Service, no Privacy Policy and no way to delete an account.

---

## 2. Checklist against the minimum requirements in the brief

| Requirement | Status | Evidence / note |
|---|---|---|
| Responsive UI | ✅ | Bootstrap 5.3. No horizontal overflow at 375px. Kanban board collapses cleanly |
| Bootstrap or equivalent | ✅ | `client/index.html:11` |
| JavaScript interactivity | ✅ | Drag-and-drop, modals, search and priority filter, reminders, polling |
| Client-side validation | ⚠️ | HTML5 + Bootstrap `was-validated` work (tested on Register). Task description has no `maxlength` (server limit is 500) and task title has no `minlength=3` (server requires 3) |
| Node + Express | ✅ | Express 4 |
| RESTful API | ✅ | Resource routes for `/projects`, `/projects/:id/tasks`, `/tasks/:id`, members, comments and activity. Correct 201/204/400/401/403/404/409 codes |
| Middleware | ✅ | helmet, cors, rate-limit, json limit, auth, error handler |
| Environment variables | ⚠️ | Used correctly in code, but `server/.env` is out of date (M4) |
| PostgreSQL, ≥3 related tables | ✅ | 8 tables with FKs, CHECKs and indexes |
| CRUD | ✅ | Full CRUD on projects, tasks and members (with bugs H1 and H2) |
| Registration / secure login | ✅ | Firebase email/password + Google |
| Password hashing | ⚠️ | Firebase does the hashing (scrypt). The app's own bcrypt is only used for legacy migration. Defensible, but **be ready to justify it at the viva** (H6) |
| JWT or sessions | ✅ | Firebase ID tokens (JWT) verified server-side with `verifyIdToken(token, true)` |
| Input validation | ✅ | express-validator on every write route, plus route-param checks |
| Common vulnerabilities | ⚠️ | SQLi ✅, XSS ✅, CORS ✅, headers ✅. Broken access control ❌ (H1, H2). Rate limiting is weak on serverless (H5) |
| Deployed to the cloud | ⚠️ | API is live on Vercel. **Client URL is unverified**: `taskflow-client.vercel.app` serves a *different* app (a Vite + React page showing "John Doe") |
| GitHub repo with history | ❌ | No `.git` anywhere in the project |
| ER diagram / API docs / install guide / user guide / report | ❌ / partial | Only `server/README.md` exists, and it is a partial install guide |
| Tests (report §7) | ❌ | `npm test`: 13/13 fail |

---

## 3. Findings

### Critical: these block the assessment

**C1. No git repository or commit history.**
The brief requires a "GitHub repository link showing the complete commit history" and a live walkthrough of that history. The folder has no `.git` directory. If the repo lives somewhere else, make sure it matches this code. If it doesn't exist, this costs marks under "Code quality, documentation, and GitHub repository", and it is an academic-integrity red flag, because the commit history is the evidence that the work is your own.

**C2. The test suite is completely broken (0/13 pass).**
`server/test/api.test.js` was written for the old JWT authentication. It requires `jsonwebtoken`, which is not in `package.json` and only installed as a transitive dependency, and it sets `JWT_SECRET`. The app now authenticates with Firebase, so `getFirebaseAuth()` throws a 503 in every test. Rewrite the tests to stub `services/firebaseAdmin`, then add tests for H1 and H2. Report section 7 (Testing) depends on this.

**C3. Required documentation is missing.**
These are all missing: the ER diagram, the API documentation (endpoint, method, auth, body, responses), the user guide, a root-level README or installation guide covering both client and server, and the technical report. `schema.sql` includes an unused `password_reset_tokens` table that would also appear in an ER diagram (M3).

**C4. The live client URL needs confirming.**
The API at `https://taskflow-verce.vercel.app/api/health` returns 200 over HTTPS. The Vercel project is named `taskflow-client`, but `https://taskflow-client.vercel.app` serves someone else's React app. Find the real client domain and make sure of three things:
- it is listed in `CLIENT_ORIGIN` on the API;
- it is listed in Firebase's **Authorized domains**;
- it is the URL you submit.

### High: security and functional bugs

**H1. Admins cannot edit, move or delete tasks. The server rejects them with 404.**
- `server/src/routes/tasks.js:216` (PUT) and `:263` (DELETE) only allow `pm.role = 'editor'`.
- The pre-check at `tasks.js:182` uses `canEditProject()`, which does allow admins, and the UI shows them Edit, Delete and the move arrows.
- So an admin passes the pre-check, the `UPDATE`/`DELETE` matches 0 rows, and the request returns *"Task not found or unauthorized."*
- **Fix:** use `pm.role IN ('admin','editor')` in both queries.

**H2. Removed members keep read and write access to tasks assigned to them** (broken access control, OWASP A01).
- `GET /api/tasks` includes `OR t.assignee_id = $1` (`tasks.js:43`, `:53`).
- `PUT /api/tasks/:id` explicitly lets an assigned *non-member* edit (`tasks.js:181`, `:219-224`).
- `DELETE /projects/:id/members/:userId` does not clear that user's assignments.
- **Scenario:** an owner removes a teammate. The teammate can still list and change every task that was assigned to them.
- **Fix:** drop the assignee-only branches, or set `assignee_id = NULL` for that project's tasks when a member is removed.

**H3. Admins can manage other admins.** Any admin can demote or remove another admin and issue `admin` invite codes (`projects.js:154-178`, `:264-305`). Only owners should control the admin role. At minimum, document this as a design decision.

**H4. An unauthenticated endpoint modifies accounts.** `POST /api/auth/password-reset/prepare` takes any email in `users` and does two things: it creates or links a Firebase user with a random password, and it sets `password_hash = NULL` (`auth.js:160-198`). Anyone can therefore disable a legacy user's existing password, forcing them through a reset, and response timing reveals whether an account exists. It is rate-limited to 5 per hour per IP. Consider removing it now that the migration is done.

**H5. Rate limiting is weak in production.**
- `express-rate-limit` uses an in-memory store. On Vercel serverless, each instance has its own counter, and the counter resets on cold start.
- `app.set('trust proxy', …)` is not set, so the IP used as the key may not be the client's.
- `registrationLimiter` is defined (`app.js:60`) but never applied.
- Either fix these or describe them honestly as limitations in report sections 3 and 6.

**H6. Viva risk on "password hashing" and "JWT".** The brief lists password hashing and JWT/sessions under the student's own security work. Because Firebase does both, prepare a clear justification for report section 6(c): Firebase uses scrypt, ID tokens are RS256 JWTs, and `checkRevoked` is enabled. Compare it against a bcrypt + `jsonwebtoken` design that you rejected, and explain how the Admin SDK verifies tokens.

### Medium: ToS, Privacy Policy, database and UX

**M1. There is no Terms of Service or Privacy Policy.**
- Nothing in the client mentions terms or privacy, and registration has no consent step.
- The app processes personal data: names, emails and Google profile data. It also sends data to Google/Firebase as a processor and to Vercel.
- Add `terms.html` and `privacy.html` and link them in the footer and on the Register form ("By creating an account you agree to…").
- The Privacy Policy should cover: what data is collected, why, the lawful basis, the processors (Firebase/Google, Vercel, the Postgres host), retention, the user's rights under UK GDPR and a contact address.
- The brief doesn't explicitly require these pages, but they support the security and usability marks.

**M2. Account and project lifecycle features are missing.**
- **No "delete my account" or data export.** This conflicts with the right to erasure you would promise in the Privacy Policy.
- **No "leave project"** for members.
- **No UI for deleting a project.** The API supports it (`DELETE /projects/:id`), so full CRUD can't be shown in the demo.
- **`server/README.md:39` promises ownership transfer, which isn't implemented.**

**M3. Schema hygiene.**
- `password_reset_tokens` is unused dead schema: remove it or explain it.
- `task_activity.task_id` has no FK (it is kept intentionally so the audit trail survives task deletion), so justify it in the report.
- `schema.sql` mixes `CREATE` statements with `ALTER` migration statements.
- Ownership is stored in two places, `projects.user_id` and `project_members`, which complicates every access query. Be ready to justify this design in report section 4, or move the owner into `project_members` as `role = 'owner'`.

**M4. Local configuration is broken.**
- `server/.env` still contains `JWT_SECRET` and `JWT_EXPIRES_IN`, and it has no `FIREBASE_PROJECT_ID` or `FIREBASE_SERVICE_ACCOUNT_JSON`.
- As a result `npm start` exits immediately (`index.js:4-9`).
- The `.env*` files are correctly git-ignored and Vercel-ignored ✅.

**M5. Demo mode is visible in production.** The "Continue in Local Demo Mode" button appears on the live login page. An examiner may read it as an authentication bypass, even though the data is localStorage-only. Hide it unless `APP_CONFIG.ENV === "development"`. The mock handler also contains dead routes (`/auth/login`, `/auth/register`, `/auth/password-reset/request|confirm`).

**M6. Dependencies.** `npm audit --omit=dev` reports 8 moderate vulnerabilities, all transitive through `firebase-admin` → `@google-cloud/storage`. None are exploitable through this app's code paths, but list them in the report.

**M7. Client CSP is too broad.** `connect-src 'self' http: https:` (`index.html:6`) allows connections to any host. Restrict it to the API origin and the Firebase/Google endpoints.

**M8. Minor API issues.**
- `GET /api/tasks?project_id=abc` is parsed as `NaN`, treated as "no filter", and silently returns *all* tasks.
- `POST /api/tasks` without `project_id` silently picks the user's first owned project.
- The 400 response for malformed JSON echoes the parser's internal message.

**M9. Accessibility.** The icon-only buttons on task cards have no `aria-label`: the "⋯" menu and the move arrows (`app.js:567`, `:589-590`).

---

## 4. What passed (use this as evidence in the report)

- **SQL injection:** every query uses `$n` placeholders. No string concatenation into SQL anywhere.
- **XSS:** user content is rendered via `textContent` or `escapeHtml()`. The one templated `innerHTML` escapes every user field.
- **Live security headers** (checked with curl on the deployed API): HSTS (180 days), CSP, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy: no-referrer`, COOP/CORP, `Cache-Control: no-store` on `/api`.
- **CORS:** a foreign origin (`https://evil.example`) gets **403**.
- **Auth:** no token returns **401**, a forged token returns **401**, an unknown route returns a JSON **404**, malformed JSON returns **400**.
- **Body limit:** 1 MB.
- **DB TLS:** `rejectUnauthorized: true`.
- **Invite codes:** 128-bit random codes, stored only as SHA-256 hashes, with a 7-day expiry.
- **Roles:** Owner, Admin, Editor and Viewer are enforced on the server, not just hidden in the UI (apart from H1 and H2).
- **Database:** FKs with sensible `ON DELETE` behaviour, `CHECK` constraints on status, priority, role and comment length, and indexes on the foreign keys.
- **UI:** clean Bootstrap Kanban board with drag-and-drop, search and filter, task details with comments and an activity log, due-date badges and browser reminders. Responsive at 375px with no horizontal scroll.

---

## 5. Priority fix list

1. Create the GitHub repo and push it with a genuine, incremental commit history (C1).
2. Fix H1 and H2. Add tests for both.
3. Rewrite the tests for Firebase and get `npm test` passing. Capture the output for report §7 (C2).
4. Confirm the live client URL, CORS and Firebase authorized domains (C4).
5. Add the ToS and Privacy Policy pages, a consent line on Register, and account deletion (M1, M2).
6. Add a delete-project button, and either remove the "transfer ownership" claim from the README or implement it (M2).
7. Hide demo mode in production (M5). Fix the stale `.env` (M4).
8. Produce the ER diagram, API docs, install guide and user guide (C3).
9. Decide on H3, H4 and H5, then either fix them or document them as limitations in §6.

> **Academic-integrity note:** the brief is Amber category. AI may *explain* errors and *suggest* fixes, but you must implement and understand every fix yourself, and you must declare AI use in report section 8. This QA review counts as AI-assisted analysis, so declare it.
