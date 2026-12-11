const express = require("express");
const crypto = require("crypto");
const { body, validationResult } = require("express-validator");
const db = require("../db");
const authenticateToken = require("../middleware/auth");
const { getProjectAccess, canEditProject, canManageProject } = require("../services/projectAccess");

const router = express.Router();
const MEMBER_ROLES = ["admin", "editor", "viewer"];

router.use(authenticateToken);

router.param("projectId", (req, res, next, projectId) => {
  if (!/^\d+$/.test(projectId) || Number(projectId) < 1) {
    return res.status(400).json({ message: "Invalid project ID." });
  }
  return next();
});

router.param("userId", (req, res, next, userId) => {
  if (!/^\d+$/.test(userId) || Number(userId) < 1) {
    return res.status(400).json({ message: "Invalid user ID." });
  }
  return next();
});

function sendValidationError(req, res) {
  const errors = validationResult(req);
  if (errors.isEmpty()) return false;
  res.status(400).json({ message: errors.array()[0].msg });
  return true;
}

async function getManageableProject(projectId, userId) {
  const project = await getProjectAccess(projectId, userId);
  return canManageProject(project?.role) ? project : null;
}

async function assigneeBelongsToProject(projectId, assigneeId) {
  if (assigneeId == null) return true;
  const result = await db.query(
    `SELECT 1
     FROM projects p
     LEFT JOIN project_members pm ON pm.project_id = p.id AND pm.user_id = $2
     WHERE p.id = $1 AND (p.user_id = $2 OR pm.user_id = $2)`,
    [projectId, assigneeId],
  );
  return result.rows.length > 0;
}

const ADMIN_ONLY_BY_OWNER = "Only the project owner can grant, change, or remove the Admin role.";

async function getMemberRole(projectId, userId) {
  const result = await db.query(
    "SELECT role FROM project_members WHERE project_id = $1 AND user_id = $2",
    [projectId, userId],
  );
  return result.rows[0]?.role || null;
}

// Removes a member and clears their task assignments in one transaction, so a
// removed user can never keep access to the project through an old assignment.
async function removeMemberAndAssignments(projectId, userId) {
  const client = await db.pool.connect();
  try {
    await client.query("BEGIN");
    const removed = await client.query(
      "DELETE FROM project_members WHERE project_id = $1 AND user_id = $2 RETURNING user_id",
      [projectId, userId],
    );
    if (removed.rows.length) {
      await client.query(
        "UPDATE tasks SET assignee_id = NULL, updated_at = NOW() WHERE project_id = $1 AND assignee_id = $2",
        [projectId, userId],
      );
    }
    await client.query("COMMIT");
    return removed.rows.length > 0;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

async function recordProjectTaskActivity(projectId, taskId, userId, action, details) {
  try {
    await db.query(
      `INSERT INTO task_activity (project_id, task_id, user_id, action, details)
       VALUES ($1, $2, $3, $4, $5)`,
      [projectId, taskId, userId, action, details],
    );
  } catch (err) {
    console.error("Record task activity error:", err);
  }
}

router.get("/", async (req, res, next) => {
  try {
    const result = await db.query(
      `SELECT p.*, CASE WHEN p.user_id = $1 THEN 'owner' ELSE pm.role END AS role,
              COUNT(DISTINCT t.id)::int AS task_count
       FROM projects p
       LEFT JOIN project_members pm ON pm.project_id = p.id AND pm.user_id = $1
       LEFT JOIN tasks t ON t.project_id = p.id
       WHERE p.user_id = $1 OR pm.user_id = $1
       GROUP BY p.id, pm.role
       ORDER BY p.created_at ASC`,
      [req.user.id],
    );
    return res.json(result.rows);
  } catch (err) {
    return next(err);
  }
});

router.post(
  "/",
  [
    body("name").isString().trim().isLength({ min: 1, max: 120 })
      .withMessage("Project name is required and must be at most 120 characters."),
    body("description").optional().isString().isLength({ max: 5000 }),
  ],
  async (req, res, next) => {
    if (sendValidationError(req, res)) return;
    try {
      const { name, description } = req.body;
      const result = await db.query(
        `INSERT INTO projects (user_id, name, description)
         VALUES ($1, $2, $3)
         RETURNING *`,
        [req.user.id, name.trim(), (description || "").trim()],
      );
      return res.status(201).json({ ...result.rows[0], role: "owner", task_count: 0 });
    } catch (err) {
      return next(err);
    }
  },
);

router.post(
  "/join",
  [body("code").isString().trim().isLength({ min: 16, max: 64 }).withMessage("Enter a valid project code.")],
  async (req, res, next) => {
    if (sendValidationError(req, res)) return;
    try {
      const codeHash = crypto.createHash("sha256").update(req.body.code.trim().toUpperCase()).digest("hex");
      const inviteResult = await db.query(
        `SELECT p.id, p.name, p.user_id, i.role
         FROM project_invites i
         JOIN projects p ON p.id = i.project_id
         WHERE i.code_hash = $1 AND i.expires_at > NOW()`,
        [codeHash],
      );
      const invite = inviteResult.rows[0];
      if (!invite) return res.status(404).json({ message: "That code is invalid or has expired." });
      if (Number(invite.user_id) === Number(req.user.id)) {
        return res.status(409).json({ message: "You already own this project." });
      }
      const joined = await db.query(
        `INSERT INTO project_members (project_id, user_id, role, added_by)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (project_id, user_id) DO NOTHING
         RETURNING project_id`,
        [invite.id, req.user.id, invite.role, invite.user_id],
      );
      if (!joined.rows.length) return res.status(409).json({ message: "You are already a member of this project." });
      return res.status(201).json({ projectId: invite.id, projectName: invite.name, role: invite.role });
    } catch (err) {
      return next(err);
    }
  },
);

router.get("/:projectId/invite-code", async (req, res, next) => {
  try {
    const project = await getManageableProject(req.params.projectId, req.user.id);
    if (!project) return res.status(404).json({ message: "Project not found or you cannot manage its team." });
    const result = await db.query(
      "SELECT role, created_at, expires_at FROM project_invites WHERE project_id = $1 AND expires_at > NOW()",
      [project.id],
    );
    return res.json(result.rows[0] || null);
  } catch (err) {
    return next(err);
  }
});

router.post(
  "/:projectId/invite-code",
  [body("role").optional().isIn(MEMBER_ROLES).withMessage("Choose Admin, Editor, or Viewer.")],
  async (req, res, next) => {
    if (sendValidationError(req, res)) return;
    try {
      const project = await getManageableProject(req.params.projectId, req.user.id);
      if (!project) return res.status(404).json({ message: "Project not found or you cannot manage its team." });
      const code = crypto.randomBytes(16).toString("hex").toUpperCase();
      const codeHash = crypto.createHash("sha256").update(code).digest("hex");
      const role = req.body.role || "editor";
      if (role === "admin" && project.role !== "owner") {
        return res.status(403).json({ message: ADMIN_ONLY_BY_OWNER });
      }
      const result = await db.query(
        `INSERT INTO project_invites (project_id, code_hash, role, created_by, expires_at)
         VALUES ($1, $2, $3, $4, NOW() + INTERVAL '7 days')
         ON CONFLICT (project_id) DO UPDATE
         SET code_hash = EXCLUDED.code_hash, role = EXCLUDED.role,
             created_by = EXCLUDED.created_by, created_at = NOW(), expires_at = EXCLUDED.expires_at
         RETURNING role, expires_at`,
        [project.id, codeHash, role, req.user.id],
      );
      return res.status(201).json({ code, role: result.rows[0].role, expiresAt: result.rows[0].expires_at });
    } catch (err) {
      return next(err);
    }
  },
);

router.delete("/:projectId/invite-code", async (req, res, next) => {
  try {
    const project = await getManageableProject(req.params.projectId, req.user.id);
    if (!project) return res.status(404).json({ message: "Project not found or you cannot manage its team." });
    await db.query("DELETE FROM project_invites WHERE project_id = $1", [project.id]);
    return res.json({ revoked: true });
  } catch (err) {
    return next(err);
  }
});

router.get("/:projectId/members", async (req, res, next) => {
  try {
    const project = await getProjectAccess(req.params.projectId, req.user.id);
    if (!project) return res.status(404).json({ message: "Project not found." });

    const result = await db.query(
      `SELECT * FROM (
         SELECT u.id, u.name, u.email, 'owner'::text AS role, p.created_at AS joined_at
         FROM projects p
         JOIN users u ON u.id = p.user_id
         WHERE p.id = $1
         UNION ALL
         SELECT u.id, u.name, u.email, pm.role, pm.created_at AS joined_at
         FROM project_members pm
         JOIN users u ON u.id = pm.user_id
         WHERE pm.project_id = $1
       ) AS project_people
       ORDER BY CASE role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 WHEN 'editor' THEN 2 ELSE 3 END, name`,
      [project.id],
    );
    return res.json({ projectId: project.id, role: project.role, members: result.rows });
  } catch (err) {
    return next(err);
  }
});

router.post(
  "/:projectId/members",
  [
    body("email").isString().trim().isEmail().withMessage("Enter a valid email address."),
    body("role").optional().isIn(MEMBER_ROLES).withMessage("Choose Admin, Editor, or Viewer."),
  ],
  async (req, res, next) => {
    if (sendValidationError(req, res)) return;
    try {
      const project = await getManageableProject(req.params.projectId, req.user.id);
      if (!project) return res.status(404).json({ message: "Project not found or you cannot manage its team." });
      const role = req.body.role || "editor";
      if (role === "admin" && project.role !== "owner") {
        return res.status(403).json({ message: ADMIN_ONLY_BY_OWNER });
      }

      const email = req.body.email.trim().toLowerCase();
      const userResult = await db.query(
        "SELECT id, name, email FROM users WHERE email = $1",
        [email],
      );
      const user = userResult.rows[0];
      if (!user) {
        return res.status(404).json({ message: "That account is not registered yet. Ask them to create an account first." });
      }
      if (user.id === project.user_id) {
        return res.status(409).json({ message: "The project owner is already a member." });
      }

      const existing = await db.query(
        "SELECT 1 FROM project_members WHERE project_id = $1 AND user_id = $2",
        [project.id, user.id],
      );
      if (existing.rows.length) {
        return res.status(409).json({ message: "This person is already on the project." });
      }

      await db.query(
        `INSERT INTO project_members (project_id, user_id, role, added_by)
         VALUES ($1, $2, $3, $4)`,
        [project.id, user.id, role, req.user.id],
      );
      return res.status(201).json({ ...user, role });
    } catch (err) {
      return next(err);
    }
  },
);

router.put(
  "/:projectId/members/:userId",
  [body("role").isIn(MEMBER_ROLES).withMessage("Choose Admin, Editor, or Viewer.")],
  async (req, res, next) => {
    if (sendValidationError(req, res)) return;
    try {
      const project = await getManageableProject(req.params.projectId, req.user.id);
      if (!project) return res.status(404).json({ message: "Project not found or you cannot manage its team." });

      const currentRole = await getMemberRole(project.id, req.params.userId);
      if (!currentRole) return res.status(404).json({ message: "Project member not found." });
      if (project.role !== "owner" && (currentRole === "admin" || req.body.role === "admin")) {
        return res.status(403).json({ message: ADMIN_ONLY_BY_OWNER });
      }

      const result = await db.query(
        `UPDATE project_members
         SET role = $1
         WHERE project_id = $2 AND user_id = $3
         RETURNING user_id AS id, role`,
        [req.body.role, project.id, req.params.userId],
      );
      if (!result.rows.length) return res.status(404).json({ message: "Project member not found." });
      return res.json(result.rows[0]);
    } catch (err) {
      return next(err);
    }
  },
);

router.delete("/:projectId/members/:userId", async (req, res, next) => {
  try {
    const project = await getManageableProject(req.params.projectId, req.user.id);
    if (!project) return res.status(404).json({ message: "Project not found or you cannot manage its team." });
    if (Number(req.params.userId) === project.user_id) {
      return res.status(400).json({ message: "The project owner cannot be removed." });
    }

    const currentRole = await getMemberRole(project.id, req.params.userId);
    if (!currentRole) return res.status(404).json({ message: "Project member not found." });
    const removingSelf = Number(req.params.userId) === Number(req.user.id);
    if (currentRole === "admin" && project.role !== "owner" && !removingSelf) {
      return res.status(403).json({ message: ADMIN_ONLY_BY_OWNER });
    }

    const removed = await removeMemberAndAssignments(project.id, Number(req.params.userId));
    if (!removed) return res.status(404).json({ message: "Project member not found." });
    return res.json({ removed: true, userId: Number(req.params.userId) });
  } catch (err) {
    return next(err);
  }
});

router.post("/:projectId/leave", async (req, res, next) => {
  try {
    const project = await getProjectAccess(req.params.projectId, req.user.id);
    if (!project) return res.status(404).json({ message: "Project not found." });
    if (project.role === "owner") {
      return res.status(400).json({ message: "Owners cannot leave. Transfer ownership or delete the project first." });
    }
    await removeMemberAndAssignments(project.id, req.user.id);
    return res.json({ left: true, projectId: project.id });
  } catch (err) {
    return next(err);
  }
});

router.post(
  "/:projectId/transfer-ownership",
  [body("userId").isInt({ min: 1 }).withMessage("Choose a project member.")],
  async (req, res, next) => {
    if (sendValidationError(req, res)) return;
    try {
      const project = await getProjectAccess(req.params.projectId, req.user.id);
      if (!project || project.role !== "owner") {
        return res.status(404).json({ message: "Project not found or you are not the owner." });
      }
      const newOwnerId = Number(req.body.userId);
      if (newOwnerId === Number(req.user.id)) {
        return res.status(400).json({ message: "You already own this project." });
      }

      const client = await db.pool.connect();
      try {
        await client.query("BEGIN");
        const member = await client.query(
          "DELETE FROM project_members WHERE project_id = $1 AND user_id = $2 RETURNING user_id",
          [project.id, newOwnerId],
        );
        if (!member.rows.length) {
          await client.query("ROLLBACK");
          return res.status(404).json({ message: "The new owner must already be a project member." });
        }
        await client.query(
          "UPDATE projects SET user_id = $1, updated_at = NOW() WHERE id = $2",
          [newOwnerId, project.id],
        );
        await client.query(
          `INSERT INTO project_members (project_id, user_id, role, added_by)
           VALUES ($1, $2, 'admin', $3)`,
          [project.id, req.user.id, newOwnerId],
        );
        await client.query("COMMIT");
      } catch (err) {
        await client.query("ROLLBACK").catch(() => {});
        throw err;
      } finally {
        client.release();
      }
      return res.json({ transferred: true, projectId: project.id, ownerId: newOwnerId, yourRole: "admin" });
    } catch (err) {
      return next(err);
    }
  },
);

router.get("/:projectId", async (req, res, next) => {
  try {
    const project = await getProjectAccess(req.params.projectId, req.user.id);
    if (!project) return res.status(404).json({ message: "Project not found." });
    return res.json(project);
  } catch (err) {
    return next(err);
  }
});

router.put(
  "/:projectId",
  [
    body("name").optional().isString().trim().isLength({ min: 1, max: 120 })
      .withMessage("Project name must be 1–120 characters."),
    body("description").optional().isString().trim().isLength({ max: 5000 }),
  ],
  async (req, res, next) => {
    if (sendValidationError(req, res)) return;
    try {
      const project = await getManageableProject(req.params.projectId, req.user.id);
      if (!project) return res.status(404).json({ message: "Project not found or you cannot manage its settings." });

      const name = req.body.name !== undefined ? req.body.name.trim() : project.name;
      const description = req.body.description !== undefined ? req.body.description.trim() : project.description;
      const result = await db.query(
        `UPDATE projects SET name = $1, description = $2, updated_at = NOW()
         WHERE id = $3 RETURNING *`,
        [name, description, project.id],
      );
      return res.json({ ...result.rows[0], role: project.role });
    } catch (err) {
      return next(err);
    }
  },
);

router.delete("/:projectId", async (req, res, next) => {
  try {
    const project = await getProjectAccess(req.params.projectId, req.user.id);
    if (!project || project.role !== "owner") return res.status(404).json({ message: "Project not found or you are not the owner." });
    await db.query("DELETE FROM projects WHERE id = $1", [project.id]);
    return res.json({ deleted: true, id: project.id });
  } catch (err) {
    return next(err);
  }
});

router.get("/:projectId/tasks", async (req, res, next) => {
  try {
    const project = await getProjectAccess(req.params.projectId, req.user.id);
    if (!project) return res.status(404).json({ message: "Project not found." });

    const result = await db.query(
      `SELECT t.*, u.name AS assignee_name
       FROM tasks t
       LEFT JOIN users u ON u.id = t.assignee_id
       WHERE t.project_id = $1
       ORDER BY t.created_at DESC`,
      [project.id],
    );
    return res.json(result.rows);
  } catch (err) {
    return next(err);
  }
});

router.post(
  "/:projectId/tasks",
  [
    body("title").isString().trim().isLength({ min: 3, max: 120 })
      .withMessage("Task title must be 3–120 characters."),
    body("description").optional({ nullable: true }).isString().trim().isLength({ max: 500 }),
    body("status").optional().isIn(["todo", "in_progress", "done"]),
    body("priority").optional().isIn(["low", "medium", "high"]),
    body("due_date").optional({ nullable: true, checkFalsy: true }).isISO8601()
      .withMessage("Due date must be a valid date."),
    body("assignee_id").optional({ nullable: true }).isInt({ min: 1 }),
  ],
  async (req, res, next) => {
    if (sendValidationError(req, res)) return;
    try {
      const project = await getProjectAccess(req.params.projectId, req.user.id);
      if (!project) return res.status(404).json({ message: "Project not found." });
      if (!canEditProject(project.role)) return res.status(403).json({ message: "You have view-only access to this project." });

      const assigneeId = req.body.assignee_id ?? null;
      if (assigneeId != null && !(await assigneeBelongsToProject(project.id, Number(assigneeId)))) {
        return res.status(400).json({ message: "Assignees must be members of this project." });
      }

      const result = await db.query(
        `INSERT INTO tasks (project_id, assignee_id, title, description, status, priority, due_date)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING *`,
        [project.id, assigneeId, req.body.title.trim(), req.body.description || "",
          req.body.status || "todo", req.body.priority || "medium", req.body.due_date || null],
      );
      await recordProjectTaskActivity(project.id, result.rows[0].id, req.user.id, "created", `Created “${req.body.title.trim()}”`);
      return res.status(201).json(result.rows[0]);
    } catch (err) {
      return next(err);
    }
  },
);

module.exports = router;
