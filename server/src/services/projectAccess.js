const db = require("../db");

async function getProjectAccess(projectId, userId) {
  const result = await db.query(
    `SELECT p.*, CASE WHEN p.user_id = $2 THEN 'owner' ELSE pm.role END AS role
     FROM projects p
     LEFT JOIN project_members pm
       ON pm.project_id = p.id AND pm.user_id = $2
     WHERE p.id = $1 AND (p.user_id = $2 OR pm.user_id = $2)`,
    [projectId, userId],
  );
  return result.rows[0] || null;
}

function canEditProject(role) {
  return role === "owner" || role === "admin" || role === "editor";
}

function canManageProject(role) {
  return role === "owner" || role === "admin";
}

module.exports = { getProjectAccess, canEditProject, canManageProject };
