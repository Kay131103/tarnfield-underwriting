/**
 * Processes all RECEIVED submissions on a deployed instance through the API,
 * quota-aware and paced. Usage: npx tsx scripts/processAll.ts [--base URL]
 */
import { loadEnv } from "./loadEnv";
loadEnv();

const BASE = process.argv.includes("--base") ? process.argv[process.argv.indexOf("--base") + 1] : process.env.BASE_URL || "http://localhost:3000";

async function login(): Promise<string> {
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "underwriter@tarnfield.com", password: "tarnfield" }),
  });
  const d = await res.json();
  if (!res.ok) throw new Error(d.error);
  return d.token;
}

async function main() {
  const token = await login();
  const headers = { "content-type": "application/json", authorization: `Bearer ${token}` };
  const subs = (await (await fetch(`${BASE}/api/submissions`, { headers })).json()).submissions;
  const targets = subs
    .filter((s: any) => !s.decision) // everything not finally decided is fair game for (re)processing
    .filter((s: any) => s.stage !== "done")
    .map((s: any) => s.id);
  console.log(`processing ${targets.length} submissions on ${BASE}`);
  let pass = 0;
  let active = targets;
  let quota = false;
  while (active.length && pass < 25) {
    const next: string[] = [];
    for (const id of active) {
      try {
        const r = await fetch(`${BASE}/api/submissions/${id}/process`, { method: "POST", headers });
        const d = await r.json();
        if (d.done) { console.log(`✓ ${id} ready`); continue; }
        if (d.message && /quota/i.test(d.message)) { quota = true; continue; }
        next.push(id);
      } catch {
        next.push(id);
      }
    }
    active = [...new Set(next)];
    pass++;
    if (!active.length || quota) break;
    console.log(`pass ${pass}: ${active.length} in progress`);
    await new Promise((r) => setTimeout(r, 8000));
  }
  if (quota) console.log("⛔ quota exhausted — resume later by re-running this script");
  else console.log("done");
}
main().catch((e) => { console.error(e.message ?? e); process.exit(1); });
