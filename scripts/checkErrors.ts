import { loadEnv } from "./loadEnv";
import { initDb, db } from "../src/db";
loadEnv();
async function main() {
  await initDb();
  const r = await db().execute(
    "SELECT s.ref, a.agent, a.status, a.error FROM agent_runs a JOIN submissions s ON s.id=a.submission_id WHERE a.status = 'error' ORDER BY a.started_at DESC LIMIT 6",
  );
  for (const x of r.rows as any[]) console.log(x.ref, "|", x.agent, "|", String(x.error).slice(0, 250));
}
main();
