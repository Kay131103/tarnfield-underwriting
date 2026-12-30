import { loadEnv } from "./loadEnv";
import { initDb, db } from "../src/db";
loadEnv();
async function main() {
  await initDb();
  const sid = process.argv[2];
  const r = await db().execute({
    sql: "SELECT event, payload_json FROM audit_events WHERE submission_id = ? ORDER BY seq",
    args: [sid],
  });
  for (const x of r.rows as any[]) console.log(x.event, "→", String(x.payload_json).slice(0, 130));
}
main();
