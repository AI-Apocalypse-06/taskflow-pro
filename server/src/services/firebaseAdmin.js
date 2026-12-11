const admin = require("firebase-admin");

function getFirebaseAuth() {
  if (admin.apps.length) return admin.auth();
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!raw) {
    const error = new Error("Firebase Authentication is not configured on the API.");
    error.status = 503;
    throw error;
  }
  let serviceAccount;
  try { serviceAccount = JSON.parse(raw); }
  catch {
    const error = new Error("Firebase service account configuration is invalid.");
    error.status = 503;
    throw error;
  }
  if (serviceAccount.project_id !== process.env.FIREBASE_PROJECT_ID) {
    const error = new Error("Firebase service account does not match the configured project.");
    error.status = 503;
    throw error;
  }
  admin.initializeApp({
    credential: admin.credential.cert(serviceAccount),
    projectId: process.env.FIREBASE_PROJECT_ID,
  });
  return admin.auth();
}

module.exports = { getFirebaseAuth };
