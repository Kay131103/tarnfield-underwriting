/**
 * Seeds ALL 18 demo scenarios against a running instance (local or deployed) and
 * drives every pipeline stage via the API — exactly like the UI's seeder.
 * Failed stages are retried on later passes (the pipeline is resumable by design).
 * Usage: npx tsx scripts/seedDemo.ts [--base http://localhost:3000] [--email ...]
 */
import { loadEnv } from "./loadEnv";
loadEnv();

const BASE = process.argv.includes("--base") ? process.argv[process.argv.indexOf("--base") + 1] : process.env.BASE_URL || "http://localhost:3000";
const EMAIL = process.argv.includes("--email") ? process.argv[process.argv.indexOf("--email") + 1] : "assistant@tarnfield.com";

const SCENARIO_KEYS = [
  "within_appetite", "missing_info", "conflicting_values", "outside_appetite",
  "higher_authority", "heavy_claims", "duplicate", "malicious", "pre1970",
  "food_service", "location_limit", "minimal_email", "senior_review",
  "cuo_review", "exception_low_value", "claims_stale", "building_incomplete", "large_multiloc",
];

async function login(): Promise<string> {
  for (let i = 0; i < 3; i++) {
    try {
      const res = await fetch(`${BASE}/api/auth/login`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: EMAIL, password: "tarnfield" }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error);
      return d.token;
    } catch (e) {
      if (i === 2) throw e;
      await new Promise((r) => setTimeout(r, 4000));
    }
  }
  throw new Error("unreachable");
}

async function api(h: any, path: string, body?: string) {
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(`${BASE}${path}`, { method: body ? "POST" : "GET", headers: h, body });
      return { status: r.status, data: await r.json() };
    } catch (e) {
      if (i === 2) throw e;
      await new Promise((r) => setTimeout(r, 5000));
    }
  }
  throw new Error("unreachable");
}

async function main() {
  const token = await login();
  const headers = { "content-type": "application/json", authorization: `Bearer ${token}` };
  const ids: string[] = [];
  console.log(`Seeding ${SCENARIO_KEYS.length} scenarios on ${BASE}…`);
  for (const key of SCENARIO_KEYS) {
    const { data: d } = await api(headers, "/api/demo/seed", JSON.stringify({ scenario: key }));
    ids.push(d.id);
    console.log(`  seeded ${key} → ${d.ref}${d.duplicate_of ? " (duplicate of " + d.duplicate_of + ")" : ""}`);
  }
  console.log("Processing…");
  let pass = 0;
  let active = ids;
  let quotaExhausted = false;
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  while (active.length && pass < 30) {
    const next: string[] = [];
    let firstError = "";
    for (const id of active) {
      try {
        const { data: d } = await api(headers, `/api/submissions/${id}/process`);
        if (d.done) continue;
        if (d.message && /quota|rate|demand/i.test(d.message)) {
          firstError = firstError || d.message;
          continue; // don't hammer on quota errors — they don't resolve by retrying
        }
        next.push(id);
      } catch {
        next.push(id);
      }
    }
    // detect quota exhaustion from the audit trail instead of hammering
    try {
      const audit = await api(headers, `/api/audit?q=agent.failed&limit=1`);
      const lastFail = audit.events?.[0];
      if (lastFail && /exceeded your current quota/i.test(lastFail.payload_json)) {
        quotaExhausted = true;
        break;
      }
    } catch { /* ignore */ }
    active = [...new Set(next)];
    pass++;
    if (active.length === 0) break;
    console.log(`  pass ${pass}: ${active.length} in progress`);
    await sleep(10000); // pace politely between passes
    if (quotaExhausted) break;
  }
  if (quotaExhausted) {
    console.log("⛔ Gemini free-tier daily quota exhausted. The pipeline is resumable — re-run this script after the daily reset (midnight Pacific).");
  } else {
    console.log("Done.");
  }
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
