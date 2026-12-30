import { loadEnv } from "./loadEnv";
import { initDb, db } from "../src/db";
loadEnv();
async function main() {
  await initDb();
  const subs = await db().execute({ sql: "SELECT id, ref FROM submissions WHERE ref LIKE 'SUB-2026-000%'", args: [] });
  for (const s of subs.rows as any[]) {
    const f = await db().execute({ sql: "SELECT type, severity, message FROM findings WHERE submission_id = ?", args: [s.id] });
    console.log(`\n${s.ref}: ${f.rows.length} findings`);
    for (const x of f.rows as any[]) console.log("  ", x.severity, x.type, String(x.message).slice(0, 110));
  }
}
main();
