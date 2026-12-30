import { loadEnv } from "./loadEnv";
import { initDb, db } from "../src/db";
import { buildScenarioAttachments, SCENARIOS } from "../src/lib/synthetic/generator";
import { ingest } from "../src/lib/ingest";
import { processAll, loadExtracted } from "../src/lib/orchestrator";
loadEnv();

async function main() {
  await initDb();
  const sc = SCENARIOS.find((s) => s.key === "location_limit")!;
  const { email, attachments } = await buildScenarioAttachments(sc);
  const { id } = await ingest(email, attachments);
  const r = await processAll(id, 10);
  console.log("pipeline:", JSON.stringify(r));
  const data = await loadExtracted(id);
  console.log("EXTRACTED:", JSON.stringify({ bn: data.business_name, ind: data.industry_class, tiv: data.total_insured_value, locs: data.locations, claims: data.claims_history }, null, 1));
  const runs = await db().execute({ sql: "SELECT agent, status, error, output_summary FROM agent_runs WHERE submission_id=? ORDER BY started_at", args: [id] });
  for (const x of runs.rows as any[]) console.log(`run ${x.agent}: ${x.status} ${(x.error ?? x.output_summary ?? "").slice(0, 200)}`);
}
main();
