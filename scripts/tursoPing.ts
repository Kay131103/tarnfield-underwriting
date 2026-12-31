import { loadEnv } from "./loadEnv";
import { createClient } from "@libsql/client";
loadEnv();
async function main() {
  const c = createClient({
    url: "libsql://tarnfield-kay131103.aws-us-east-1.turso.io",
    authToken: process.env.TURSO_DB_TOKEN,
  });
  try {
    const r = await c.execute("SELECT 1 AS ok");
    console.log("turso connection OK:", JSON.stringify(r.rows[0]));
  } catch (e) {
    console.log("turso FAILED:", String(e).slice(0, 300));
  }
}
main();
