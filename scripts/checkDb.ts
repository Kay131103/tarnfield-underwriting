import { loadEnv } from "./loadEnv";
import { initDb, db } from "../src/db";
loadEnv();
async function main() {
  await initDb();
  const r = await db().execute("SELECT submission_id, rule_code, result FROM appetite_assessments ORDER BY created_at DESC LIMIT 20");
  console.log(JSON.stringify(r.rows, null, 1));
  const runs = await db().execute("SELECT agent, status, error FROM agent_runs ORDER BY started_at DESC LIMIT 12");
  console.log(JSON.stringify(runs.rows, null, 1));
}
main();
