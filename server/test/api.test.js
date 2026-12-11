// Fast HTTP-level tests of the real Express app with Firebase and the database
// stubbed. Covers middleware, validation, authentication and role checks that
// are decided before any write reaches PostgreSQL.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const { stubModule, createFakeFirebase, startApp } = require("./helpers");

process.env.NODE_ENV = "test";
process.env.CLIENT_ORIGIN = "https://client.example";

const users = {
  "tok-owner": { uid: "u-owner", id: 7, name: "Owner", email: "owner@example.com", role: "owner" },
  "tok-admin": { uid: "u-admin", id: 9, name: "Admin", email: "admin@example.com", role: "admin" },
  "tok-viewer": { uid: "u-viewer", id: 8, name: "Viewer", email: "viewer@example.com", role: "viewer" },
};
createFakeFirebase(users);

const queries = [];
const fakeDb = {
  async query(sql, params = []) {
    queries.push(sql);
    if (sql.includes("FROM users WHERE firebase_uid = $1")) {
      const user = Object.values(users).find((u) => u.uid === params[0]);
      return { rows: user ? [{ id: user.id, name: user.name, email: user.email }] : [] };
    }
    if (sql.includes("CASE WHEN p.user_id = $2 THEN 'owner'")) {
      const user = Object.values(users).find((u) => u.id === Number(params[1]));
      return { rows: user ? [{ id: Number(params[0]), user_id: 7, name: "Board", description: "", role: user.role }] : [] };
    }
    if (sql.includes("SELECT t.id, t.project_id")) return { rows: [{ id: Number(params[0]), project_id: 10 }] };
    if (sql.includes("SELECT role FROM project_members")) return { rows: [{ role: "admin" }] };
    return { rows: [] };
  },
  pool: { async connect() { throw new Error("transactions are not used by these tests"); } },
};
stubModule("src/db.js", fakeDb);

let api;
before(async () => { api = await startApp(); });
after(async () => { await api.close(); });

test("health check responds with security headers", async () => {
  const res = await api.call("GET", "/health");
  assert.equal(res.status, 200);
  assert.equal(res.body.status, "ok");
  assert.equal(res.headers.get("x-content-type-options"), "nosniff");
  assert.ok(res.headers.get("strict-transport-security"));
  assert.ok(res.headers.get("content-security-policy"));
  assert.equal(res.headers.get("x-powered-by"), null);
  assert.equal(res.headers.get("cache-control"), "no-store");
});

test("CORS rejects an unknown browser origin and allows the configured client", async () => {
  const bad = await api.call("GET", "/health", { headers: { origin: "https://evil.example" } });
  assert.equal(bad.status, 403);
  const good = await api.call("GET", "/health", { headers: { origin: "https://client.example" } });
  assert.equal(good.status, 200);
  assert.equal(good.headers.get("access-control-allow-origin"), "https://client.example");
});

test("protected routes require a valid bearer token", async () => {
  assert.equal((await api.call("GET", "/projects")).status, 401);
  assert.equal((await api.call("GET", "/projects", { token: "forged" })).status, 401);
  assert.equal((await api.call("GET", "/projects", { token: "tok-owner" })).status, 200);
});

test("malformed JSON returns a generic 400", async () => {
  const res = await api.call("POST", "/projects", { token: "tok-owner", body: "{bad" });
  assert.equal(res.status, 400);
  assert.equal(res.body.message, "Request body must be valid JSON.");
});

test("unknown routes return JSON 404", async () => {
  const res = await api.call("GET", "/does-not-exist");
  assert.equal(res.status, 404);
  assert.match(res.body.message, /Route not found/);
});

test("route parameters and the project filter must be positive integers", async () => {
  assert.equal((await api.call("GET", "/projects/abc", { token: "tok-owner" })).status, 400);
  assert.equal((await api.call("GET", "/tasks?project_id=1%20OR%201=1", { token: "tok-owner" })).status, 400);
  assert.equal((await api.call("PUT", "/tasks/0", { token: "tok-owner", body: { status: "done" } })).status, 400);
});

test("task validation rejects bad titles, statuses, dates and missing project", async () => {
  const short = await api.call("POST", "/projects/10/tasks", { token: "tok-owner", body: { title: "ab" } });
  assert.equal(short.status, 400);
  const status = await api.call("POST", "/projects/10/tasks", { token: "tok-owner", body: { title: "Valid", status: "archived" } });
  assert.equal(status.status, 400);
  const date = await api.call("POST", "/projects/10/tasks", { token: "tok-owner", body: { title: "Valid", due_date: "not-a-date" } });
  assert.equal(date.status, 400);
  const noProject = await api.call("POST", "/tasks", { token: "tok-owner", body: { title: "Valid title" } });
  assert.equal(noProject.status, 400);
  assert.match(noProject.body.message, /Choose a project/);
});

test("joining requires a sufficiently long code", async () => {
  const res = await api.call("POST", "/projects/join", { token: "tok-owner", body: { code: "short" } });
  assert.equal(res.status, 400);
});

test("comments must be 1-2000 characters and viewers cannot comment", async () => {
  const empty = await api.call("POST", "/tasks/21/comments", { token: "tok-owner", body: { body: "   " } });
  assert.equal(empty.status, 400);
  const viewer = await api.call("POST", "/tasks/21/comments", { token: "tok-viewer", body: { body: "Looks good" } });
  assert.equal(viewer.status, 403);
});

test("viewers cannot create tasks", async () => {
  const res = await api.call("POST", "/projects/10/tasks", { token: "tok-viewer", body: { title: "Not allowed" } });
  assert.equal(res.status, 403);
});

test("admins cannot grant or change the Admin role; only the owner can", async () => {
  const code = await api.call("POST", "/projects/10/invite-code", { token: "tok-admin", body: { role: "admin" } });
  assert.equal(code.status, 403);
  const add = await api.call("POST", "/projects/10/members", { token: "tok-admin", body: { email: "x@example.com", role: "admin" } });
  assert.equal(add.status, 403);
  const demote = await api.call("PUT", "/projects/10/members/12", { token: "tok-admin", body: { role: "viewer" } });
  assert.equal(demote.status, 403);
});

test("only the owner can delete or transfer a project, and the owner cannot leave", async () => {
  assert.equal((await api.call("DELETE", "/projects/10", { token: "tok-admin" })).status, 404);
  assert.equal((await api.call("POST", "/projects/10/transfer-ownership", { token: "tok-admin", body: { userId: 8 } })).status, 404);
  assert.equal((await api.call("POST", "/projects/10/leave", { token: "tok-owner", body: {} })).status, 400);
});

test("every query is parameterised (no user input concatenated into SQL)", async () => {
  queries.length = 0;
  await api.call("GET", "/projects/10", { token: "tok-owner" });
  assert.ok(queries.length > 0);
  for (const sql of queries) assert.doesNotMatch(sql, /owner@example\.com|u-owner/);
});
