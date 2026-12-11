const { Pool } = require("pg");

const isProduction = process.env.NODE_ENV === "production";
const useSSL = process.env.DB_SSL === "true" || isProduction;

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: useSSL ? { rejectUnauthorized: true } : false,
  max: 10,
  idleTimeoutMillis: 30000,
  // Serverless Postgres (Neon) suspends idle compute; the first connection after
  // a pause can take several seconds while it wakes, so allow up to 15 s.
  connectionTimeoutMillis: 15000
});

pool.on("error", (err) => {
  console.error("Unexpected PostgreSQL idle client error:", err);
});

module.exports = {
  query: (text, params) => pool.query(text, params),
  pool
};
