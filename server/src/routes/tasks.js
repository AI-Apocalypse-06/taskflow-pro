const express = require("express");
const { body, param, validationResult } = require("express-validator");
const db = require("../db");
const authenticateToken = require("../middleware/auth");
const { getProjectAccess, canEditProject } = require("../services/projectAccess");

const router = express.Router();
router.use(authenticateToken);

const VALID_STATUSES = ["todo", "in_progress", "done"];
const VALID_PRIORITIES = ["low", "medium", "high"];

function sendValidationError(req, res) {
  const errors = validationResult(req);
  if (errors.isEmpty()) return false;
  res.status(400).json({ message: errors.array()[0].msg });
  return true;
}

async function recordTaskActivity(projectId, taskId, userId, action, details) {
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

// GET /api/tasks (optional ?project_id= filter)
router.get("/", async (req, res) => {
  try {
    const rawProjectId = req.query.project_id;
    if (rawProjectId !== undefined && !/^[1-9]\d*$/.test(String(rawProjectId))) {
      return res.status(400).json({ message: "Invalid project ID." });
    }
    const projectId = rawProjectId ? Number(rawProjectId) : null;
    const result = projectId
      ? await db.query(
          `SELECT t.*, u.name AS assignee_name
           FROM tasks t
           JOIN projects p ON t.project_id = p.id
           LEFT JOIN users u ON t.assignee_id = u.id
           LEFT JOIN project_members pm ON pm.project_id = p.id AND pm.user_id = $2
           WHERE t.project_id = $1 AND (p.user_id = $2 OR pm.user_id = $2)
           ORDER BY t.due_date ASC NULLS LAST, t.id DESC`,
          [projectId, req.user.id],
        )
      : await db.query(
          `SELECT t.*, u.name AS assignee_name
           FROM tasks t
           JOIN projects p ON t.project_id = p.id
           LEFT JOIN users u ON t.assignee_id = u.id
           LEFT JOIN project_members pm ON pm.project_id = p.id AND pm.user_id = $1
           WHERE p.user_id = $1 OR pm.user_id = $1
           ORDER BY t.due_date ASC NULLS LAST, t.id DESC`,
          [req.user.id],
        );
    return res.json(result.rows);
  } catch (err) {
    console.error("Get tasks error:", err);
    return res.status(500).json({ message: "Failed to fetch tasks." });
  }
});

const createTaskValidation = [
  body("title").isString().trim().isLength({ min: 3, max: 120 })
    .withMessage("Task title must be 3–120 characters."),
  body("description").optional({ nullable: true }).isString().trim().isLength({ max: 500 }),
  body("priority").optional().isIn(VALID_PRIORITIES),
  body("status").optional().isIn(VALID_STATUSES),
  body("due_date").optional({ nullable: true, checkFalsy: true }).isISO8601()
    .withMessage("Due date must be a valid date."),
  body("dueDate").optional({ nullable: true, checkFalsy: true }).isISO8601()
    .withMessage("Due date must be a valid date."),
  body("project_id").isInt({ min: 1 }).withMessage("Choose a project before adding tasks."),
  body("assignee_id").optional({ nullable: true }).isInt({ min: 1 }),
];

router.post("/", createTaskValidation, async (req, res) => {
  if (sendValidationError(req, res)) return;
  const { title, description = "", priority = "medium", status = "todo", assignee_id = null } = req.body;
  const requestedProjectId = req.body.project_id ? Number(req.body.project_id) : null;
  const dueDate = req.body.due_date ?? req.body.dueDate ?? null;

  try {
    const projectId = requestedProjectId;
    const project = await getProjectAccess(projectId, req.user.id);
    if (!project) return res.status(404).json({ message: "Project not found." });
    if (!canEditProject(project.role)) {
      return res.status(403).json({ message: "You have view-only access to this project." });
    }

    if (assignee_id != null) {
      const member = await db.query(
        `SELECT 1 FROM projects p
         LEFT JOIN project_members pm ON pm.project_id = p.id AND pm.user_id = $2
         WHERE p.id = $1 AND (p.user_id = $2 OR pm.user_id = $2)`,
        [projectId, assignee_id],
      );
      if (!member.rows.length) {
        return res.status(400).json({ message: "Assignees must be members of this project." });
      }
    }

    const result = await db.query(
      `INSERT INTO tasks (project_id, assignee_id, title, description, priority, status, due_date)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING *, NULL::text AS assignee_name`,
      [projectId, assignee_id, title.trim(), description || "", priority, status, dueDate || null],
    );
    await recordTaskActivity(projectId, result.rows[0].id, req.user.id, "created", `Created “${title.trim()}”`);
    return res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error("Create task error:", err);
    return res.status(500).json({ message: "Failed to create task." });
  }
});

router.put(
  "/:id",
  [
    param("id").isInt({ min: 1 }),
    body("title").optional().isString().trim().isLength({ min: 3, max: 120 })
      .withMessage("Task title must be 3–120 characters."),
    body("description").optional({ nullable: true }).isString().trim().isLength({ max: 500 }),
    body("priority").optional().isIn(VALID_PRIORITIES),
    body("status").optional().isIn(VALID_STATUSES),
    body("due_date").optional({ nullable: true, checkFalsy: true }).isISO8601()
      .withMessage("Due date must be a valid date."),
    body("dueDate").optional({ nullable: true, checkFalsy: true }).isISO8601()
      .withMessage("Due date must be a valid date."),
    body("assignee_id").optional({ nullable: true }).isInt({ min: 1 }),
  ],
  async (req, res) => {
    if (sendValidationError(req, res)) return;
    const fields = {
      title: req.body.title,
      description: req.body.description,
      priority: req.body.priority,
      status: req.body.status,
      dueDate: req.body.due_date ?? req.body.dueDate,
      assigneeId: req.body.assignee_id,
    };
    const has = {
      title: Object.hasOwn(req.body, "title"),
      description: Object.hasOwn(req.body, "description"),
      priority: Object.hasOwn(req.body, "priority"),
      status: Object.hasOwn(req.body, "status"),
      dueDate: Object.hasOwn(req.body, "due_date") || Object.hasOwn(req.body, "dueDate"),
      assigneeId: Object.hasOwn(req.body, "assignee_id"),
    };
    if (!Object.values(has).some(Boolean)) {
      return res.status(400).json({ message: "Provide at least one task field to update." });
    }

    try {
      const accessResult = await db.query(
        `SELECT p.id AS project_id, p.user_id AS owner_id, pm.role AS member_role,
                t.assignee_id, t.title AS old_title, t.status AS old_status
         FROM tasks t
         JOIN projects p ON p.id = t.project_id
         LEFT JOIN project_members pm ON pm.project_id = p.id AND pm.user_id = $2
         WHERE t.id = $1`,
        [Number(req.params.id), req.user.id],
      );
      const access = accessResult.rows[0];
      if (!access) return res.status(404).json({ message: "Task not found or unauthorized." });

      const role = access.owner_id === req.user.id ? "owner" : access.member_role;
      if (!canEditProject(role)) {
        return res.status(role === "viewer" ? 403 : 404).json({
          message: role === "viewer" ? "You have view-only access to this project." : "Task not found or unauthorized.",
        });
      }

      if (has.assigneeId && fields.assigneeId != null) {
        const assignee = await db.query(
          `SELECT 1 FROM projects p
           LEFT JOIN project_members pm ON pm.project_id = p.id AND pm.user_id = $2
           WHERE p.id = (SELECT project_id FROM tasks WHERE id = $1)
             AND (p.user_id = $2 OR pm.user_id = $2)`,
          [Number(req.params.id), fields.assigneeId],
        );
        if (!assignee.rows.length) {
          return res.status(400).json({ message: "Assignees must be members of this project." });
        }
      }

      const result = await db.query(
        `UPDATE tasks t
         SET title = CASE WHEN $1 THEN $2 ELSE t.title END,
             description = CASE WHEN $3 THEN $4 ELSE t.description END,
             priority = CASE WHEN $5 THEN $6 ELSE t.priority END,
             status = CASE WHEN $7 THEN $8 ELSE t.status END,
             due_date = CASE WHEN $9 THEN $10::date ELSE t.due_date END,
             assignee_id = CASE WHEN $11 THEN $12::integer ELSE t.assignee_id END,
             updated_at = NOW()
         FROM projects p
         WHERE t.id = $13 AND t.project_id = p.id
           AND (
             p.user_id = $14
             OR EXISTS (
               SELECT 1 FROM project_members pm
               WHERE pm.project_id = p.id AND pm.user_id = $14 AND pm.role IN ('admin', 'editor')
             )
           )
         RETURNING t.*`,
        [
          has.title, fields.title, has.description, fields.description ?? "",
          has.priority, fields.priority, has.status, fields.status,
          has.dueDate, fields.dueDate || null, has.assigneeId, fields.assigneeId ?? null,
          Number(req.params.id), req.user.id,
        ],
      );
      if (!result.rows.length) return res.status(404).json({ message: "Task not found or unauthorized." });
      const changed = [];
      if (has.title && fields.title !== access.old_title) changed.push("title");
      if (has.description) changed.push("description");
      if (has.priority) changed.push("priority");
      if (has.status && fields.status !== access.old_status) changed.push(`status to ${fields.status}`);
      if (has.dueDate) changed.push("due date");
      if (has.assigneeId) changed.push("assignee");
      if (changed.length) {
        await recordTaskActivity(access.project_id, result.rows[0].id, req.user.id, "updated", `Updated ${changed.join(", ")}`);
      }
      return res.json(result.rows[0]);
    } catch (err) {
      console.error("Update task error:", err);
      return res.status(500).json({ message: "Failed to update task." });
    }
  },
);

router.delete("/:id", [param("id").isInt({ min: 1 })], async (req, res) => {
  if (sendValidationError(req, res)) return;
  try {
    const result = await db.query(
      `DELETE FROM tasks t USING projects p
       WHERE t.id = $1 AND t.project_id = p.id
         AND (
           p.user_id = $2
           OR EXISTS (
             SELECT 1 FROM project_members pm
             WHERE pm.project_id = p.id AND pm.user_id = $2 AND pm.role IN ('admin', 'editor')
           )
         )
       RETURNING t.id, t.project_id, t.title`,
      [Number(req.params.id), req.user.id],
    );
    if (!result.rows.length) {
      return res.status(404).json({ message: "Task not found or you do not have permission to delete it." });
    }
    await recordTaskActivity(result.rows[0].project_id, result.rows[0].id, req.user.id, "deleted", `Deleted “${result.rows[0].title}”`);
    return res.status(204).send();
  } catch (err) {
    console.error("Delete task error:", err);
    return res.status(500).json({ message: "Failed to delete task." });
  }
});

async function getAccessibleTask(taskId, userId) {
  const result = await db.query(
    `SELECT t.id, t.project_id
     FROM tasks t
     JOIN projects p ON p.id = t.project_id
     LEFT JOIN project_members pm ON pm.project_id = p.id AND pm.user_id = $2
     WHERE t.id = $1 AND (p.user_id = $2 OR pm.user_id = $2)`,
    [taskId, userId],
  );
  return result.rows[0] || null;
}

router.get("/:id/comments", [param("id").isInt({ min: 1 })], async (req, res, next) => {
  if (sendValidationError(req, res)) return;
  try {
    const task = await getAccessibleTask(Number(req.params.id), req.user.id);
    if (!task) return res.status(404).json({ message: "Task not found." });
    const result = await db.query(
      `SELECT c.id, c.body, c.created_at, c.user_id, u.name AS author_name
       FROM task_comments c LEFT JOIN users u ON u.id = c.user_id
       WHERE c.task_id = $1 ORDER BY c.created_at ASC`,
      [task.id],
    );
    return res.json(result.rows);
  } catch (err) { return next(err); }
});

router.post(
  "/:id/comments",
  [param("id").isInt({ min: 1 }), body("body").isString().trim().isLength({ min: 1, max: 2000 }).withMessage("Comment must be 1–2000 characters.")],
  async (req, res, next) => {
    if (sendValidationError(req, res)) return;
    try {
      const task = await getAccessibleTask(Number(req.params.id), req.user.id);
      if (!task) return res.status(404).json({ message: "Task not found." });
      const access = await getProjectAccess(task.project_id, req.user.id);
      if (!canEditProject(access?.role)) return res.status(403).json({ message: "Viewers cannot add comments." });
      const result = await db.query(
        `INSERT INTO task_comments (task_id, user_id, body)
         VALUES ($1, $2, $3)
         RETURNING id, body, created_at, user_id`,
        [task.id, req.user.id, req.body.body.trim()],
      );
      await recordTaskActivity(task.project_id, task.id, req.user.id, "commented", "Added a comment");
      return res.status(201).json({ ...result.rows[0], author_name: req.user.name });
    } catch (err) { return next(err); }
  },
);

router.get("/:id/activity", [param("id").isInt({ min: 1 })], async (req, res, next) => {
  if (sendValidationError(req, res)) return;
  try {
    const task = await getAccessibleTask(Number(req.params.id), req.user.id);
    if (!task) return res.status(404).json({ message: "Task not found." });
    const result = await db.query(
      `SELECT a.id, a.action, a.details, a.created_at, u.name AS actor_name
       FROM task_activity a LEFT JOIN users u ON u.id = a.user_id
       WHERE a.task_id = $1 ORDER BY a.created_at DESC LIMIT 50`,
      [task.id],
    );
    return res.json(result.rows);
  } catch (err) { return next(err); }
});

module.exports = router;
