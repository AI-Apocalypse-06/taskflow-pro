require("dotenv").config();
const fs = require("fs");

const requiredEnvironment = ["DATABASE_URL", "FIREBASE_PROJECT_ID", "FIREBASE_SERVICE_ACCOUNT_JSON"];
const missingEnvironment = requiredEnvironment.filter((name) => !process.env[name]);
if (missingEnvironment.length) {
  console.error(`Missing required environment variables: ${missingEnvironment.join(", ")}`);
  process.exit(1);
}
const http = require("http");
const https = require("https");
const app = require("./app");
const { pool } = require("./db");

const PORT = Number(process.env.PORT) || 5001;
const tlsKeyPath = process.env.HTTPS_KEY_PATH;
const tlsCertPath = process.env.HTTPS_CERT_PATH;
if (Boolean(tlsKeyPath) !== Boolean(tlsCertPath)) {
  console.error("Set both HTTPS_KEY_PATH and HTTPS_CERT_PATH to enable HTTPS.");
  process.exit(1);
}
const server = tlsKeyPath
  ? https.createServer(
      { key: fs.readFileSync(tlsKeyPath), cert: fs.readFileSync(tlsCertPath) },
      app,
    )
  : http.createServer(app);
const protocol = tlsKeyPath ? "https" : "http";

async function startServer() {
  try {
    const client = await pool.connect();
    await client.query("SELECT 1");
    client.release();
    console.log("PostgreSQL connection established.");

    server.listen(PORT, () => {
      console.log(`TaskFlow Pro API running on ${protocol}://localhost:${PORT}`);
    });
  } catch (err) {
    console.error("Failed to connect to PostgreSQL:", err.message);
    process.exit(1);
  }
}

function shutdown(signal) {
  console.log(`Received ${signal}. Closing HTTP server and DB pool...`);
  server.close(async () => {
    await pool.end();
    process.exit(0);
  });
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

startServer();
