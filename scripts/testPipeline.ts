/**
 * Pipeline test: ingest scenario 1, run all stages, print the result + audit.
 * Run: npx tsx scripts/testPipeline.ts [scenarioKey]
 */
import { loadEnv } from "./loadEnv";
import { initDb } from "../src/db";
import { SCENARIOS, buildScenarioAttachments } from "../src/lib/synthetic/generator";
import { ingest, extractSheets } from "../src/lib/ingest";
import { processAll, loadExtracted } from "../src/lib/orchestrator";
import { db } from "../src/db";

async function main() {
  loadEnv();
  await initDb();
  const key = process.argv[2];
  const sc = SCENARIOS.find((s) => s.key === key) ?? SCENARIOS[0];
  const { email, attachments } = await buildScenarioAttachments(sc);
  const { id, ref } = await ingest(email, attachments);
  console.log(`ingested ${sc.key} → ${ref} (${id})`);

  const t0 = Date.now();
  const result = await processAll(id);
  console.log(`pipeline: ${JSON.stringify(result)} in ${((Date.now() - t0) / 1000).toFixed(1)}s`);

  const data = await loadExtracted(id);
  console.log("\nEXTRACTED:", JSON.stringify({ business_name: data.business_name, industry: data.industry_class, tiv: data.total_insured_value, locs: data.locations?.length, claims: data.claims_history?.length }, null, 1));

  const findings = await db().execute({ sql: "SELECT type, severity, message FROM findings WHERE submission_id=?", args: [id] });
  console.log("\nFINDINGS:");
  for (const f of findings.rows as any[]) console.log(` - [${f.severity}] ${f.type}: ${f.message}`);

  const assessments = await db().execute({ sql: "SELECT rule_code, result, evidence FROM appetite_assessments WHERE submission_id=?", args: [id] });
  console.log("\nAPPETITE:");
  for (const a of assessments.rows as any[]) console.log(` - ${a.rule_code}: ${a.result} (${String(a.evidence).slice(0, 80)})`);

  const rec = await db().execute({ sql: "SELECT action, summary, rationale FROM recommendations WHERE submission_id=? ORDER BY created_at DESC", args: [id] });
  const r = rec.rows[0] as any;
  if (r) {
    console.log(`\nRECOMMENDATION: ${r.action}`);
    console.log(`  ${r.summary}`);
    console.log(`  ${String(r.rationale).slice(0, 300)}`);
  }
  const sub = await db().execute({ sql: "SELECT status, stage FROM submissions WHERE id=?", args: [id] });
  console.log("\nFINAL:", JSON.stringify(sub.rows[0]));
}
main().catch((e) => {
  console.error("FAILED:", e?.message ?? e);
  process.exit(1);
});
