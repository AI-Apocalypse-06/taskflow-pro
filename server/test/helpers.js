// Shared test helpers: stub Firebase Admin (and optionally the database) and
// start the real Express app on a random local port.
const path = require("node:path");
const Module = require("node:module");

function stubModule(relativePath, exports) {
  const filename = require.resolve(path.join(__dirname, "..", relativePath));
  const stub = new Module(filename);
  stub.filename = filename;
  stub.loaded = true;
  stub.exports = exports;
  require.cache[filename] = stub;
}

// Test identities: the bearer token is simply a key into this map.
function createFakeFirebase(identities) {
  const deleted = [];
  const auth = {
    async verifyIdToken(token) {
      const identity = identities[token];
      if (!identity) {
        const error = new Error("Firebase ID token has invalid signature.");
        error.code = "auth/argument-error";
        throw error;
      }
      return { uid: identity.uid, email: identity.email, name: identity.name, email_verified: true };
    },
    async deleteUser(uid) { deleted.push(uid); },
    async getUser(uid) { const e = new Error("no user"); e.code = "auth/user-not-found"; e.uid = uid; throw e; },
    async getUserByEmail() { const e = new Error("no user"); e.code = "auth/user-not-found"; throw e; },
    async createUser(props) { return { uid: props.uid, email: props.email, emailVerified: false }; },
    async updateUser(uid) { return { uid }; },
  };
  stubModule("src/services/firebaseAdmin.js", { getFirebaseAuth: () => auth });
  return { auth, deleted };
}

async function startApp() {
  const app = require("../src/app");
  const server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}/api`;

  async function call(method, pathname, { token, body, headers = {} } = {}) {
    const response = await fetch(`${base}${pathname}`, {
      method,
      headers: {
        ...(body !== undefined ? { "content-type": "application/json" } : {}),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
      body: body === undefined ? undefined : (typeof body === "string" ? body : JSON.stringify(body)),
    });
    const text = await response.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch { json = text; }
    return { status: response.status, body: json, headers: response.headers };
  }

  return { server, call, close: () => new Promise((resolve) => server.close(resolve)) };
}

module.exports = { stubModule, createFakeFirebase, startApp };
