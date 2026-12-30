import { loadEnv } from "./loadEnv";
import { initDb, db } from "../src/db";
loadEnv();
async function main() {
  await initDb();
  const refs = process.argv.slice(2);
  for (const ref of refs) {
    const s = await db().execute({ sql: "SELECT id, ref, status, computed_tiv_cents, value_verified, required_authority FROM submissions WHERE ref = ?", args: [ref] });
    const row = s.rows[0] as any;
    if (!row) { console.log(ref, "not found"); continue; }
    console.log(`\n=== ${row.ref} status=${row.status} computed_tiv=${row.computed_tiv_cents != null ? row.computed_tiv_cents / 100 : null} verified=${row.value_verified} authority=${row.required_authority}`);
    const f = await db().execute({ sql: "SELECT severity, type, message FROM findings WHERE submission_id = ?", args: [row.id] });
    for (const x of f.rows as any[]) console.log("  F:", x.severity, x.type, String(x.message).slice(0, 130));
    const a = await db().execute({ sql: "SELECT rule_code, result, evidence FROM appetite_assessments WHERE submission_id = ?", args: [row.id] });
    for (const x of a.rows as any[]) console.log("  A:", x.rule_code, x.result, "|", String(x.evidence).slice(0, 90));
    const rec = await db().execute({ sql: "SELECT action FROM recommendations WHERE submission_id = ?", args: [row.id] });
    console.log("  REC:", (rec.rows[0] as any)?.action);
  }
}
main();
