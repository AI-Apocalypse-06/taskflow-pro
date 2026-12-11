// End-to-end tests against a real PostgreSQL database (Firebase is stubbed).
// Skipped unless TEST_DATABASE_URL is set. The database is wiped, so its name
// must contain "test". See README "Running the tests".
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test, before, after } = require("node:test");
const { createFakeFirebase, startApp } = require("./helpers");

const url = process.env.TEST_DATABASE_URL;
const skip = !url ? "set TEST_DATABASE_URL to run the PostgreSQL integration tests" : false;

process.env.NODE_ENV = "test";
process.env.DB_SSL = process.env.DB_SSL || "false";
if (url) process.env.DATABASE_URL = url;

const people = {
  owner: { uid: "u-owner", name: "Olivia Owner", email: "owner@example.com" },
  admin: { uid: "u-admin", name: "Adam Admin", email: "admin@example.com" },
  editor: { uid: "u-editor", name: "Eve Editor", email: "editor@example.com" },
  viewer: { uid: "u-viewer", name: "Vic Viewer", email: "viewer@example.com" },
  outsider: { uid: "u-outsider", name: "Oscar Outsider", email: "outsider@example.com" },
};
const tokens = Object.fromEntries(Object.entries(people).map(([key, p]) => [`tok-${key}`, p]));
const tok = (key) => `tok-${key}`;

let api;
let db;
let firebase;
const ids = {};
let projectId;

before(async () => {
  if (skip) return;
  if (!/test/i.test(new URL(url).pathname)) throw new Error("TEST_DATABASE_URL must point at a database whose name contains 'test'.");
  firebase = createFakeFirebase(tokens);
  db = require("../src/db");
  await db.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
  await db.query(fs.readFileSync(path.join(__dirname, "..", "schema.sql"), "utf8"));
  for (const [key, p] of Object.entries(people)) {
    const r = await db.query("INSERT INTO users (name, email, firebase_uid) VALUES ($1, $2, $3) RETURNING id", [p.name, p.email, p.uid]);
    ids[key] = r.rows[0].id;
  }
  api = await startApp();

  const project = await api.call("POST", "/projects", { token: tok("owner"), body: { name: "Launch plan" } });
  assert.equal(project.status, 201);
  projectId = project.body.id;
  for (const [key, role] of [["admin", "admin"], ["editor", "editor"], ["viewer", "viewer"]]) {
    const added = await api.call("POST", `/projects/${projectId}/members`, { token: tok("owner"), body: { email: people[key].email, role } });
    assert.equal(added.status, 201, JSON.stringify(added.body));
  }
});

after(async () => {
  if (skip) return;
  await api?.close();
  await db?.pool.end();
});

test("admins can create, edit, move and delete tasks (H1)", { skip }, async () => {
  const created = await api.call("POST", `/projects/${projectId}/tasks`, { token: tok("admin"), body: { title: "Admin task" } });
  assert.equal(created.status, 201);
  const edited = await api.call("PUT", `/tasks/${created.body.id}`, { token: tok("admin"), body: { title: "Admin task v2", status: "in_progress" } });
  assert.equal(edited.status, 200, JSON.stringify(edited.body));
  assert.equal(edited.body.status, "in_progress");
  const removed = await api.call("DELETE", `/tasks/${created.body.id}`, { token: tok("admin") });
  assert.equal(removed.status, 204);
});

test("editors can edit; viewers and outsiders cannot", { skip }, async () => {
  const created = await api.call("POST", `/projects/${projectId}/tasks`, { token: tok("editor"), body: { title: "Editor task" } });
  assert.equal(created.status, 201);
  assert.equal((await api.call("PUT", `/tasks/${created.body.id}`, { token: tok("editor"), body: { status: "done" } })).status, 200);
  assert.equal((await api.call("PUT", `/tasks/${created.body.id}`, { token: tok("viewer"), body: { status: "todo" } })).status, 403);
  assert.equal((await api.call("DELETE", `/tasks/${created.body.id}`, { token: tok("viewer") })).status, 404);
  assert.equal((await api.call("GET", `/projects/${projectId}/tasks`, { token: tok("outsider") })).status, 404);
  assert.equal((await api.call("PUT", `/tasks/${created.body.id}`, { token: tok("outsider"), body: { status: "todo" } })).status, 404);
});

test("a removed member loses access to tasks that were assigned to them (H2)", { skip }, async () => {
  // Use a temporary member so the other tests keep their team.
  const temp = await db.query("INSERT INTO users (name, email, firebase_uid) VALUES ('Tim Temp', 'temp@example.com', 'u-temp') RETURNING id");
  tokens["tok-temp"] = { uid: "u-temp", name: "Tim Temp", email: "temp@example.com" };
  await api.call("POST", `/projects/${projectId}/members`, { token: tok("owner"), body: { email: "temp@example.com", role: "editor" } });

  const task = await api.call("POST", `/projects/${projectId}/tasks`, { token: tok("owner"), body: { title: "Assigned work", assignee_id: temp.rows[0].id } });
  assert.equal(task.status, 201);
  const visible = await api.call("GET", "/tasks", { token: "tok-temp" });
  assert.ok(visible.body.some((t) => t.id === task.body.id));

  const removed = await api.call("DELETE", `/projects/${projectId}/members/${temp.rows[0].id}`, { token: tok("owner") });
  assert.equal(removed.status, 200);

  const after = await api.call("GET", "/tasks", { token: "tok-temp" });
  assert.equal(after.body.some((t) => t.id === task.body.id), false);
  assert.equal((await api.call("PUT", `/tasks/${task.body.id}`, { token: "tok-temp", body: { status: "done" } })).status, 404);
  const row = await db.query("SELECT assignee_id FROM tasks WHERE id = $1", [task.body.id]);
  assert.equal(row.rows[0].assignee_id, null);
});

test("only the owner manages the Admin role (H3)", { skip }, async () => {
  assert.equal((await api.call("PUT", `/projects/${projectId}/members/${ids.viewer}`, { token: tok("admin"), body: { role: "admin" } })).status, 403);
  assert.equal((await api.call("POST", `/projects/${projectId}/invite-code`, { token: tok("admin"), body: { role: "admin" } })).status, 403);
  assert.equal((await api.call("PUT", `/projects/${projectId}/members/${ids.viewer}`, { token: tok("admin"), body: { role: "editor" } })).status, 200);
  assert.equal((await api.call("PUT", `/projects/${projectId}/members/${ids.viewer}`, { token: tok("owner"), body: { role: "viewer" } })).status, 200);
});

test("join codes work, are single-hash stored, and members can leave", { skip }, async () => {
  const invite = await api.call("POST", `/projects/${projectId}/invite-code`, { token: tok("owner"), body: { role: "viewer" } });
  assert.equal(invite.status, 201);
  const stored = await db.query("SELECT code_hash FROM project_invites WHERE project_id = $1", [projectId]);
  assert.notEqual(stored.rows[0].code_hash, invite.body.code);

  const joined = await api.call("POST", "/projects/join", { token: tok("outsider"), body: { code: invite.body.code } });
  assert.equal(joined.status, 201);
  assert.equal(joined.body.role, "viewer");
  assert.equal((await api.call("POST", `/projects/${projectId}/leave`, { token: tok("outsider"), body: {} })).status, 200);
  assert.equal((await api.call("GET", `/projects/${projectId}`, { token: tok("outsider") })).status, 404);
});

test("SQL injection payloads are stored as plain text", { skip }, async () => {
  const payload = "Robert'); DROP TABLE users; --";
  const created = await api.call("POST", "/projects", { token: tok("outsider"), body: { name: payload } });
  assert.equal(created.status, 201);
  assert.equal(created.body.name, payload);
  const count = await db.query("SELECT COUNT(*)::int AS n FROM users");
  assert.ok(count.rows[0].n >= 5);
});

test("users can export their data", { skip }, async () => {
  const res = await api.call("GET", "/users/me/export", { token: tok("editor") });
  assert.equal(res.status, 200);
  assert.equal(res.body.profile.email, people.editor.email);
  assert.ok(res.body.projects.some((p) => p.id === projectId && p.role === "editor"));
});

test("ownership can be transferred to a member", { skip }, async () => {
  const res = await api.call("POST", `/projects/${projectId}/transfer-ownership`, { token: tok("owner"), body: { userId: ids.admin } });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal((await api.call("GET", `/projects/${projectId}`, { token: tok("admin") })).body.role, "owner");
  assert.equal((await api.call("GET", `/projects/${projectId}`, { token: tok("owner") })).body.role, "admin");
  assert.equal((await api.call("DELETE", `/projects/${projectId}`, { token: tok("owner") })).status, 404);
});

test("account deletion is blocked while owning a shared project, otherwise erases the user", { skip }, async () => {
  const blocked = await api.call("DELETE", "/users/me", { token: tok("admin") });
  assert.equal(blocked.status, 409);
  assert.match(blocked.body.message, /Launch plan/);

  const deleted = await api.call("DELETE", "/users/me", { token: tok("outsider") });
  assert.equal(deleted.status, 204);
  assert.ok(firebase.deleted.includes(people.outsider.uid));
  const row = await db.query("SELECT 1 FROM users WHERE id = $1", [ids.outsider]);
  assert.equal(row.rows.length, 0);
  // The outsider's solo project was removed with the account.
  const solo = await db.query("SELECT 1 FROM projects WHERE user_id = $1", [ids.outsider]);
  assert.equal(solo.rows.length, 0);
});

test("owners can delete a project, which cascades to tasks", { skip }, async () => {
  const res = await api.call("DELETE", `/projects/${projectId}`, { token: tok("admin") });
  assert.equal(res.status, 200);
  const tasks = await db.query("SELECT COUNT(*)::int AS n FROM tasks WHERE project_id = $1", [projectId]);
  assert.equal(tasks.rows[0].n, 0);
});
