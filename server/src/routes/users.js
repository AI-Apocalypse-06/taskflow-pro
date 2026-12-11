const express = require("express");
const { body, validationResult } = require("express-validator");
const db = require("../db");
const authenticateToken = require("../middleware/auth");
const { getFirebaseAuth } = require("../services/firebaseAdmin");

const router = express.Router();

router.use(authenticateToken);

router.get("/me", async (req, res, next) => {
  try {
    const result = await db.query(
      "SELECT id, name, email, created_at FROM users WHERE id = $1",
      [req.user.id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ message: "User not found." });
    }
    return res.json(result.rows[0]);
  } catch (err) {
    return next(err);
  }
});

router.put(
  "/me",
  [
    body("name").isString().trim().notEmpty().isLength({ max: 100 })
      .withMessage("Name is required and must be at most 100 characters."),
    body("email").isString().trim().isEmail().withMessage("Enter a valid email address."),
  ],
  async (req, res, next) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ message: errors.array()[0].msg });

    try {
      const normalizedEmail = req.body.email.trim().toLowerCase();
      if (normalizedEmail !== String(req.user.firebaseEmail || "").toLowerCase()) {
        return res.status(409).json({ message: "Update your Firebase email before saving profile changes." });
      }
      const result = await db.query(
        `UPDATE users
         SET name = $1, email = $2
         WHERE id = $3
         RETURNING id, name, email, created_at`,
        [req.body.name.trim(), normalizedEmail, req.user.id],
      );
      return res.json(result.rows[0]);
    } catch (err) {
      if (err.code === "23505") return res.status(409).json({ message: "An account with this email already exists." });
      return next(err);
    }
  },
);

// Data export (UK GDPR right of access / portability).
router.get("/me/export", async (req, res, next) => {
  try {
    const [profile, projects, tasks, comments] = await Promise.all([
      db.query("SELECT id, name, email, created_at FROM users WHERE id = $1", [req.user.id]),
      db.query(
        `SELECT p.id, p.name, p.description, p.created_at,
                CASE WHEN p.user_id = $1 THEN 'owner' ELSE pm.role END AS role
         FROM projects p
         LEFT JOIN project_members pm ON pm.project_id = p.id AND pm.user_id = $1
         WHERE p.user_id = $1 OR pm.user_id = $1
         ORDER BY p.id`,
        [req.user.id],
      ),
      db.query(
        `SELECT t.id, t.project_id, t.title, t.description, t.status, t.priority, t.due_date, t.created_at
         FROM tasks t WHERE t.assignee_id = $1 ORDER BY t.id`,
        [req.user.id],
      ),
      db.query(
        "SELECT id, task_id, body, created_at FROM task_comments WHERE user_id = $1 ORDER BY id",
        [req.user.id],
      ),
    ]);
    res.set("Content-Disposition", 'attachment; filename="taskflow-data-export.json"');
    return res.json({
      exportedAt: new Date().toISOString(),
      profile: profile.rows[0],
      projects: projects.rows,
      assignedTasks: tasks.rows,
      comments: comments.rows,
    });
  } catch (err) {
    return next(err);
  }
});

// Permanently delete the signed-in account (UK GDPR right to erasure).
router.delete("/me", async (req, res, next) => {
  try {
    const shared = await db.query(
      `SELECT p.name FROM projects p
       WHERE p.user_id = $1
         AND EXISTS (SELECT 1 FROM project_members pm WHERE pm.project_id = p.id)
       ORDER BY p.name`,
      [req.user.id],
    );
    if (shared.rows.length) {
      return res.status(409).json({
        message: `Transfer ownership or delete these shared projects first: ${shared.rows.map((r) => r.name).join(", ")}.`,
      });
    }

    const client = await db.pool.connect();
    try {
      await client.query("BEGIN");
      // Owned (unshared) projects, their tasks and memberships cascade from users.
      await client.query("DELETE FROM users WHERE id = $1", [req.user.id]);
      try {
        await getFirebaseAuth().deleteUser(req.user.firebaseUid);
      } catch (err) {
        if (err.code !== "auth/user-not-found") throw err;
      }
      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      throw err;
    } finally {
      client.release();
    }
    return res.status(204).send();
  } catch (err) {
    return next(err);
  }
});

router.get("/", async (req, res, next) => {
  try {
    const result = await db.query(
      `SELECT DISTINCT u.id, u.name
       FROM users u
       WHERE u.id = $1
          OR EXISTS (
            SELECT 1
            FROM projects p
            LEFT JOIN project_members viewer_access
              ON viewer_access.project_id = p.id AND viewer_access.user_id = $1
            WHERE (p.user_id = $1 OR viewer_access.user_id = $1)
              AND (
                p.user_id = u.id
                OR EXISTS (
                  SELECT 1 FROM project_members teammate
                  WHERE teammate.project_id = p.id AND teammate.user_id = u.id
                )
              )
          )
       ORDER BY u.name ASC`,
      [req.user.id]
    );
    return res.json(result.rows);
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
