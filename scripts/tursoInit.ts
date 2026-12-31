import { loadEnv } from "./loadEnv";
loadEnv();
process.env.TURSO_DATABASE_URL = "libsql://tarnfield-kay131103.aws-us-east-1.turso.io";
process.env.TURSO_AUTH_TOKEN = process.env.TURSO_DB_TOKEN ?? "";
async function main() {
  const { initDb, db } = await import("../src/db");
  await initDb();
  const users = await db().execute("SELECT email, role, authority FROM users");
  console.log("users:", users.rows.length);
  const rules = await db().execute("SELECT COUNT(*) n FROM appetite_rules");
  console.log("appetite rules v2:", Number(rules.rows[0].n));
  console.log("Turso schema initialized ✓");
}
main();
