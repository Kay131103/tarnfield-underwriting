/**
 * Early smoke test: build scenario #1 documents, run the Extraction Agent on
 * them, print the structured result. Run: npx tsx scripts/testExtraction.ts
 */
import { buildScenarioAttachments, SCENARIOS } from "../src/lib/synthetic/generator";
import { extractSubmission } from "../src/agents/extraction";
import { parseXlsx } from "../src/lib/ingest";
import { loadEnv } from "./loadEnv";
import fs from "node:fs";

loadEnv();

async function main() {
  const sc = SCENARIOS[0];  const { attachments } = await buildScenarioAttachments(sc);
  fs.mkdirSync("data/samples", { recursive: true });
  for (const a of attachments) fs.writeFileSync(`data/samples/${sc.key}-${a.filename}`, a.data);
  console.log("built:", attachments.map((a) => `${a.filename} (${a.data.length}b)`).join(", "));

  const appPdf = attachments.find((a) => a.filename.endsWith(".pdf"))!.data;
  const sovBuf = attachments.find((a) => a.filename.includes("SOV"))!.data;
  const sheets = parseXlsx(sovBuf);
  console.log("sheets parsed:", sheets.map((s) => `${s.sheet}(${s.rows.length} rows)`).join(", "));

  const t0 = Date.now();
  const extraction = await extractSubmission({
    emailSubject: sc.email.subject,
    emailBody: sc.email.body,
    applicationPdf: appPdf,
    sheets,
  });
  console.log(`extraction in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  console.log(JSON.stringify(extraction, null, 2));
}
main().catch((e) => {
  console.error("FAILED:", e?.message ?? e);
  process.exit(1);
});
