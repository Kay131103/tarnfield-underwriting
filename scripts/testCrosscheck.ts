import { loadEnv } from "./loadEnv";
import { buildScenarioAttachments, SCENARIOS } from "../src/lib/synthetic/generator";
import { parseXlsx } from "../src/lib/ingest";
import { crossCheckLocations } from "../src/lib/crosscheck";
loadEnv();

async function main() {
  const sc = SCENARIOS.find((s) => s.key === "building_incomplete")!;
  const { attachments } = await buildScenarioAttachments(sc);
  const sovBuf = attachments.find((a) => a.filename.includes("SOV"))!.data;
  const sheets = parseXlsx(sovBuf);
  console.log("sheets:", JSON.stringify(sheets.map((s) => ({ sheet: s.sheet, meta: s.meta, headers: s.headers, rows: s.rows.length })), null, 1).slice(0, 500));
  const extraction = { locations: [{ address: "940 Journal St", city: "St. Louis", state: "MO", building_value: 480000, contents_value: 220000, business_interruption_value: 80000, year_built: 2008, construction_type: "Masonry non-combustible" }] };
  const cc = crossCheckLocations(extraction as any, sheets);
  console.log("corrections:", cc.corrections);
  console.log("locations:", JSON.stringify(cc.locations));
}
main();
