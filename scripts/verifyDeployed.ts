/** Smoke test against the deployed app. Usage: npx tsx scripts/verifyDeployed.ts [--base URL] */
import { loadEnv } from "./loadEnv";
loadEnv();
const BASE = process.argv.includes("--base") ? process.argv[process.argv.indexOf("--base") + 1] : process.env.VERIFY_BASE || "https://tarnfield-underwriting.vercel.app";

async function main() {
  console.log("base:", BASE);
  const login = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "underwriter@tarnfield.com", password: "tarnfield" }),
  });
  const { token } = await login.json();
  if (!token) throw new Error("login failed: " + JSON.stringify(await login.text()));
  console.log("✓ login");
  const h = { "content-type": "application/json", authorization: `Bearer ${token}` };

  // seed one scenario
  const seed = await fetch(`${BASE}/api/demo/seed`, { method: "POST", headers: h, body: JSON.stringify({ scenario: "within_appetite" }) });
  const sd = await seed.json();
  console.log("✓ seeded", sd.ref, sd.duplicate_of ? `(dup of ${sd.duplicate_of})` : "");

  // process step by step
  for (let i = 0; i < 8; i++) {
    const r = await fetch(`${BASE}/api/submissions/${sd.id}/process`, { method: "POST", headers: h });
    const d = await r.json();
    console.log(`  step ${i + 1}: ${d.stage} → ${d.status}`);
    if (d.done || d.status === "PROCESSING_FAILED") break;
  }

  // decision
  const subs = await (await fetch(`${BASE}/api/submissions?status=READY_FOR_UNDERWRITING`, { headers: h })).json();
  const target = subs.submissions?.[0];
  const dec = await fetch(`${BASE}/api/submissions/${target.id}/decision`, {
    method: "POST", headers: h,
    body: JSON.stringify({ action: "quote", rationale: "Deployed verification: complete submission, within appetite v2, values reconciled." }),
  });
  console.log(dec.status === 200 ? "✓ decision recorded on deployed app" : "✗ decision failed " + dec.status);
  const sync = await fetch(`${BASE}/api/submissions/${target.id}/sync-policy`, { method: "POST", headers: h, body: JSON.stringify({ type: "decision" }) });
  const sy = await sync.json();
  console.log(sync.status === 200 ? `✓ policy sync → ${sy.external_ref}` : "✗ sync failed " + sync.status);
}
main().catch((e) => { console.error("FAILED:", e.message ?? e); process.exit(1); });
