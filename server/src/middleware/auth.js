const { getFirebaseAuth } = require("../services/firebaseAdmin");
const db = require("../db");

async function authenticateToken(req, res, next) {
  const authHeader = req.headers.authorization || "";
  const [scheme, token] = authHeader.split(" ");
  if (scheme !== "Bearer" || !token) {
    return res.status(401).json({ message: "Access denied. Sign in to continue." });
  }

  try {
    const decoded = await getFirebaseAuth().verifyIdToken(token, true);
    const result = await db.query(
      "SELECT id, name, email FROM users WHERE firebase_uid = $1",
      [decoded.uid],
    );
    if (!result.rows.length) {
      return res.status(401).json({ message: "Your account session is not ready. Please sign in again." });
    }
    req.user = {
      ...result.rows[0],
      firebaseUid: decoded.uid,
      firebaseEmail: decoded.email,
      firebaseName: decoded.name,
    };
    return next();
  } catch (err) {
    if (err.status === 503) return res.status(503).json({ message: err.message });
    return res.status(401).json({ message: "Invalid or expired session. Please sign in again." });
  }
}

module.exports = authenticateToken;
