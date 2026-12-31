import { loadEnv } from "./loadEnv";
import { createClient } from "@libsql/client";
loadEnv();
async function main() {
  const jwt = (await import("node:fs")).promises;
  const token = (await jwt.readFile("data/turso_db_token.txt", "utf8")).trim();
  const c = createClient({ url: "libsql://tarnfield-kay131103.aws-us-east-1.turso.io", authToken: token });
  // reset every non-decided submission to re-run from extraction
  const r = await c.execute(
    "UPDATE submissions SET stage = 'intake', status = 'REPROCESSING', process_started_at = NULL, process_finished_at = NULL WHERE decided_by IS NULL",
  );
  console.log("reset rows:", r.rows_affected);
  // clear stale agent findings/fields so re-extraction starts clean
  await c.execute("DELETE FROM extracted_fields");
  await c.execute("DELETE FROM findings WHERE resolved = 0");
  await c.execute("DELETE FROM appetite_assessments");
  await c.execute("DELETE FROM recommendations");
  await c.execute("DELETE FROM agent_runs WHERE status != 'running'");
  console.log("deployed DB reset — run scripts/processAll.ts when quota is available");
}
main();
