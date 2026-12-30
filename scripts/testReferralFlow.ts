/** Test the referral → higher-authority follow-up flow (addendum §9). */
import { loadEnv } from "./loadEnv";
loadEnv();
const BASE = "http://localhost:3000";

async function login(email: string) {
  const r = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password: "tarnfield" }),
  });
  return (await r.json()).token;
}

async function main() {
  const uw = await login("underwriter@tarnfield.com");
  const senior = await login("senior@tarnfield.com");
  const subs = await (await fetch(`${BASE}/api/submissions?status=REFERRED`, { headers: { authorization: `Bearer ${uw}` } })).json();
  const target = subs.submissions?.[0];
  if (!target) { console.log("! no REFERRED submission; run scripts/testEnforcement.ts first"); return; }
  console.log("target:", target.ref, "TIV", target.tiv_usd);

  // standard underwriter tries to quote the referred >$10M submission → still blocked
  const r1 = await fetch(`${BASE}/api/submissions/${target.id}/decision`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${uw}` },
    body: JSON.stringify({ action: "quote", rationale: "standard authority attempting post-referral quote" }),
  });
  const d1 = await r1.json();
  console.log(r1.status === 403 && d1.code === "AUTHORITY_INSUFFICIENT" ? "✓ post-referral quote still blocked for standard authority" : `✗ got ${r1.status}: ${JSON.stringify(d1)}`);

  // senior quotes it → allowed, prior referral preserved
  const r2 = await fetch(`${BASE}/api/submissions/${target.id}/decision`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${senior}` },
    body: JSON.stringify({ action: "quote", rationale: "Senior review of referred submission: exposure acceptable per appetite v2; quote approved." }),
  });
  const d2 = await r2.json();
  console.log(r2.status === 200 ? `✓ senior follow-up quote recorded (${d2.action})` : `✗ got ${r2.status}: ${JSON.stringify(d2)}`);

  // audit contains the original referral + follow-up
  const audit = await (await fetch(`${BASE}/api/audit?submission_id=${target.id}`, { headers: { authorization: `Bearer ${senior}` } })).json();
  const hasReferral = audit.events.some((e: any) => e.event === "decision.made");
  const hasFollowup = audit.events.some((e: any) => e.event === "decision.followup_from_referral");
  console.log(hasReferral && hasFollowup ? "✓ audit preserves referral + follow-up decision" : `✗ audit missing events (referral=${hasReferral}, followup=${hasFollowup})`);
}
main();
