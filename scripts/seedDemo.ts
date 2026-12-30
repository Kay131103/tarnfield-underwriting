/**
 * Seeds the 12 demo scenarios against a running instance (local or deployed) and
 * drives every pipeline stage via the API — exactly like the UI's seeder.
 * Usage: npx tsx scripts/seedDemo.ts [--base http://localhost:3000] [--email ...]
 */
import { loadEnv } from "./loadEnv";
loadEnv();

const BASE = process.argv.includes("--base") ? process.argv[process.argv.indexOf("--base") + 1] : process.env.BASE_URL || "http://localhost:3000";
const EMAIL = process.argv.includes("--email") ? process.argv[process.argv.indexOf("--email") + 1] : "assistant@tarnfield.com";

const SCENARIOS: { key: string }[] = [
  { key: "within_appetite" }, { key: "missing_info" }, { key: "conflicting_values" },
  { key: "outside_appetite" }, { key: "higher_authority" }, { key: "heavy_claims" },
  { key: "duplicate" }, { key: "malicious" }, { key: "pre1970" },
  { key: "food_service" }, { key: "location_limit" }, { key: "minimal_email" },
];

async function login(): Promise<string> {
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: EMAIL, password: "tarnfield" }),
  });
  const d = await res.json();
  if (!res.ok) throw new Error(d.error);
  return d.token;
}

async function main() {
  const token = await login();
  const headers = { "content-type": "application/json", authorization: `Bearer ${token}` };
  const ids: string[] = [];
  console.log(`Seeding ${SCENARIOS.length} scenarios on ${BASE}…`);
  for (const s of SCENARIOS) {
    const r = await fetch(`${BASE}/api/demo/seed`, {
      method: "POST", headers,
      body: JSON.stringify({ scenario: s.key }),
    });
    const d = await r.json();
    if (!r.ok) throw new Error(d.error);
    ids.push(d.id);
    console.log(`  seeded ${s.key} → ${d.ref}${d.duplicate_of ? " (duplicate of " + d.duplicate_of + ")" : ""}`);
  }
  console.log("Processing…");
  let pass = 0;
  let active = ids;
  while (active.length && pass < 40) {
    const next: string[] = [];
    for (const id of active) {
      const r = await fetch(`${BASE}/api/submissions/${id}/process`, { method: "POST", headers });
      const d = await r.json();
      process.stdout.write(`${d.stage}/${d.status} `);
      if (!d.done && d.status !== "error") next.push(id);
    }
    console.log("");
    active = next;
    pass++;
  }
  console.log("Done. All prepared submissions are ready for human review.");
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
