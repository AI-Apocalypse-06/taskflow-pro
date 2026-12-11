const express = require("express");
const bcrypt = require("bcryptjs");
const crypto = require("crypto");
const { body, validationResult } = require("express-validator");
const db = require("../db");
const { getFirebaseAuth } = require("../services/firebaseAdmin");

const router = express.Router();
const RESET_MESSAGE = "If an account exists for that email, a reset link will be sent.";

function validate(req, res) {
  const errors = validationResult(req);
  if (errors.isEmpty()) return false;
  res.status(400).json({ message: errors.array()[0].msg });
  return true;
}

async function verifyFirebaseRequest(req) {
  const [scheme, token] = String(req.headers.authorization || "").split(" ");
  if (scheme !== "Bearer" || !token) {
    const error = new Error("Sign in to continue.");
    error.status = 401;
    throw error;
  }
  return getFirebaseAuth().verifyIdToken(token, true);
}

router.post(
  "/session",
  [body("name").optional().isString().trim().isLength({ max: 100 })],
  async (req, res, next) => {
    if (validate(req, res)) return;
    try {
      const identity = await verifyFirebaseRequest(req);
      const email = String(identity.email || "").trim().toLowerCase();
      if (!email) return res.status(400).json({ message: "Your Firebase account has no email address." });

      const client = await db.pool.connect();
      try {
        await client.query("BEGIN");
        let result = await client.query(
          "SELECT id, name, email, created_at FROM users WHERE firebase_uid = $1 FOR UPDATE",
          [identity.uid],
        );
        if (!result.rows.length) {
          result = await client.query(
            "SELECT id, name, email, created_at, firebase_uid FROM users WHERE email = $1 FOR UPDATE",
            [email],
          );
          if (result.rows.length) {
            const existing = result.rows[0];
            if (!existing.firebase_uid && identity.email_verified !== true) {
              await client.query("ROLLBACK");
              return res.status(409).json({
                message: "This email already has a TaskFlow account. Sign in with its existing password to migrate it.",
              });
            }
            if (existing.firebase_uid && existing.firebase_uid !== identity.uid) {
              await client.query("ROLLBACK");
              return res.status(409).json({ message: "This email is linked to another sign-in account." });
            }
            if (identity.firebase?.sign_in_provider === "google.com" && identity.email_verified !== true) {
              await client.query("ROLLBACK");
              return res.status(403).json({ message: "Verify your Google email before linking this account." });
            }
            result = await client.query(
              `UPDATE users SET firebase_uid = $1, name = $2, email = $4, password_hash = NULL
               WHERE id = $3 RETURNING id, name, email, created_at`,
              [identity.uid, req.body.name?.trim() || identity.name || existing.name, existing.id, email],
            );
          } else {
            result = await client.query(
              `INSERT INTO users (name, email, firebase_uid, password_hash)
               VALUES ($1, $2, $3, NULL)
               RETURNING id, name, email, created_at`,
              [req.body.name?.trim() || identity.name || email.split("@")[0], email, identity.uid],
            );
          }
        }
        let user = result.rows[0];
        if (user.email !== email || user.name !== (identity.name || req.body.name || user.name)) {
          const refreshed = await client.query(
            `UPDATE users SET email = $1, name = $2, password_hash = NULL
             WHERE id = $3 RETURNING id, name, email, created_at`,
            [email, identity.name || req.body.name?.trim() || user.name, user.id],
          );
          user = refreshed.rows[0];
        } else {
          await client.query("UPDATE users SET password_hash = NULL WHERE id = $1", [user.id]);
        }
        await client.query("COMMIT");
        return res.json({ user });
      } catch (err) {
        await client.query("ROLLBACK").catch(() => {});
        if (err.code === "23505") return res.status(409).json({ message: "An account with this email already exists." });
        throw err;
      } finally {
        client.release();
      }
    } catch (err) {
      if (err.status) return res.status(err.status).json({ message: err.message });
      return next(err);
    }
  },
);

// Upgrade a legacy bcrypt account only after the user proves their current password.
router.post(
  "/legacy-login",
  [
    body("email").isString().trim().isEmail().withMessage("Enter a valid email address."),
    body("password").isString().notEmpty().isLength({ max: 128 }).withMessage("Enter your password."),
  ],
  async (req, res, next) => {
    if (validate(req, res)) return;
    try {
      const email = req.body.email.trim().toLowerCase();
      const result = await db.query(
        "SELECT id, name, email, password_hash, firebase_uid FROM users WHERE email = $1",
        [email],
      );
      const legacy = result.rows[0];
      if (!legacy?.password_hash || !(await bcrypt.compare(req.body.password, legacy.password_hash))) {
        return res.status(401).json({ message: "Invalid email or password." });
      }

      const auth = getFirebaseAuth();
      let firebaseUser;
      if (legacy.firebase_uid) {
        try {
          firebaseUser = await auth.getUser(legacy.firebase_uid);
          firebaseUser = await auth.updateUser(firebaseUser.uid, { password: req.body.password });
        } catch (err) {
          if (err.code !== "auth/user-not-found") throw err;
        }
      }
      if (!firebaseUser) {
        try {
          firebaseUser = await auth.getUserByEmail(email);
          firebaseUser = await auth.updateUser(firebaseUser.uid, { password: req.body.password });
        } catch (err) {
          if (err.code !== "auth/user-not-found") throw err;
          firebaseUser = await auth.createUser({
            uid: legacy.firebase_uid || `taskflow-${legacy.id}`,
            email,
            password: req.body.password,
            displayName: legacy.name,
          });
        }
      }
      await db.query("UPDATE users SET firebase_uid = $1 WHERE id = $2", [firebaseUser.uid, legacy.id]);
      return res.json({ message: "Account migrated. Sign in again to continue." });
    } catch (err) {
      if (err.status) return res.status(err.status).json({ message: err.message });
      return next(err);
    }
  },
);

router.post(
  "/password-reset/prepare",
  [body("email").isString().trim().isEmail().withMessage("Enter a valid email address.")],
  async (req, res, next) => {
    if (validate(req, res)) return;
    try {
      const email = req.body.email.trim().toLowerCase();
      // Only legacy (pre-Firebase) accounts need preparing: they have no Firebase
      // user yet, so Firebase could not email them a reset link. This endpoint is
      // unauthenticated, so it never removes or changes an existing credential:
      // the legacy bcrypt password keeps working until the user actually resets.
      const result = await db.query(
        `SELECT id, email FROM users
         WHERE email = $1 AND firebase_uid IS NULL AND password_hash IS NOT NULL`,
        [email],
      );
      const row = result.rows[0];
      if (row) {
        const auth = getFirebaseAuth();
        let firebaseUser;
        try { firebaseUser = await auth.getUserByEmail(email); }
        catch (err) {
          if (err.code !== "auth/user-not-found") throw err;
          firebaseUser = await auth.createUser({
            uid: `taskflow-${row.id}`,
            email,
            password: crypto.randomBytes(48).toString("base64url"),
          });
        }
        // Link only an account we just created or one whose email ownership is
        // proven; never link a stranger's unverified Firebase signup to this row.
        if (firebaseUser.uid === `taskflow-${row.id}` || firebaseUser.emailVerified) {
          await db.query(
            "UPDATE users SET firebase_uid = $1 WHERE id = $2 AND firebase_uid IS NULL",
            [firebaseUser.uid, row.id],
          );
        }
      }
      return res.json({ message: RESET_MESSAGE });
    } catch (err) {
      if (err.status) return res.status(err.status).json({ message: err.message });
      console.error("Firebase password-reset preparation failed:", err.message);
      return res.status(503).json({ message: "Password reset is temporarily unavailable." });
    }
  },
);

module.exports = router;
