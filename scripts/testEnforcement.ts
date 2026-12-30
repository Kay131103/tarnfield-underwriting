/** Quick RBAC + flow test against a running server. */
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
  const as = await login("assistant@tarnfield.com");
  console.log("✓ logged in underwriter + assistant");

  // no auth → 401
  const r1 = await fetch(`${BASE}/api/submissions`);
  console.log(r1.status === 401 ? "✓ no-auth blocked (401)" : `✗ no-auth got ${r1.status}`);

  // assistant cannot decide → 403
  const subs = await (await fetch(`${BASE}/api/submissions?status=READY_FOR_UNDERWRITING`, { headers: { authorization: `Bearer ${uw}` } })).json();
  const target = subs.submissions.find((s: any) => s.stage === "human_review");
  if (!target) {
    console.log("! no ready submission; seeding one is needed first");
    return;
  }
  const r2 = await fetch(`${BASE}/api/submissions/${target.id}/decision`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${as}` },
    body: JSON.stringify({ action: "quote", rationale: "assistant attempt — should be forbidden" }),
  });
  console.log(r2.status === 403 ? "✓ assistant decision FORBIDDEN (403)" : `✗ assistant decision got ${r2.status}`);

  // no rationale → 400
  const r3 = await fetch(`${BASE}/api/submissions/${target.id}/decision`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${uw}` },
    body: JSON.stringify({ action: "quote", rationale: "short" }),
  });
  console.log(r3.status === 400 ? "✓ short rationale rejected (400)" : `✗ short rationale got ${r3.status}`);

  // underwriter decides → 200
  const r4 = await fetch(`${BASE}/api/submissions/${target.id}/decision`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${uw}` },
    body: JSON.stringify({ action: "quote", rationale: "Within appetite on all deterministic rules; clean claims history. Accepting AI recommendation." }),
  });
  const d4 = await r4.json();
  console.log(r4.status === 200 ? `✓ underwriter decision recorded (${d4.action}, override=${d4.override})` : `✗ decision failed: ${JSON.stringify(d4)}`);

  // AUTHORITY: standard underwriter cannot quote >$10M (senior review scenario) → 403
  const sr = subs.submissions.find((s: any) => s.ref === "SUB-2026-0013" && !s.decided_by) ?? subs.submissions.find((s: any) => (s.tiv_usd ?? 0) > 10_000_000 && !s.decided_by);
  if (sr) {
    const ra = await fetch(`${BASE}/api/submissions/${sr.id}/decision`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${uw}` },
      body: JSON.stringify({ action: "quote", rationale: "Attempting to quote above my underwriting authority — must be blocked" }),
    });
    const da = await ra.json();
    console.log(ra.status === 403 && da.code === "AUTHORITY_INSUFFICIENT" ? `✓ quote above $10M blocked for standard underwriter (403 AUTHORITY_INSUFFICIENT)` : `✗ authority check got ${ra.status}: ${JSON.stringify(da)}`);

    // …but can still REFER it
    const rr = await fetch(`${BASE}/api/submissions/${sr.id}/decision`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${uw}` },
      body: JSON.stringify({ action: "refer", rationale: "Above my quote authority — referring to senior underwriter for review" }),
    });
    console.log(rr.status === 200 ? "✓ referral allowed for standard underwriter" : `✗ referral got ${rr.status}: ${JSON.stringify(await rr.json())}`);

    // senior underwriter CAN quote it
    const senior = await login("senior@tarnfield.com");
    const rs = await fetch(`${BASE}/api/submissions/${sr.id}/decision`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${senior}` },
      body: JSON.stringify({ action: "quote", rationale: "Senior underwriter review: within referral criteria and acceptable exposure; approving quote per appetite v2" }),
    });
    console.log(rs.status === 200 ? "✓ senior underwriter can quote above $10M" : `✗ senior quote got ${rs.status}: ${JSON.stringify(await rs.json())}`);
  } else {
    console.log("! no >$10M submission available for authority tests");
  }

  // double decide → 409
  const r5 = await fetch(`${BASE}/api/submissions/${target.id}/decision`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${uw}` },
    body: JSON.stringify({ action: "decline", rationale: "trying to change the decision after the fact" }),
  });
  console.log(r5.status === 409 ? "✓ double-decision blocked (409)" : `✗ double decision got ${r5.status}`);

  // policy sync by assistant → allowed after decision
  const r6 = await fetch(`${BASE}/api/submissions/${target.id}/sync-policy`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${as}` },
  });
  const d6 = await r6.json();
  console.log(r6.status === 200 ? `✓ policy sync → ${d6.external_ref}` : `✗ sync failed ${r6.status}`);

  // sync before decision → 409 (re-fetch list AFTER the decision)
  const fresh = await (await fetch(`${BASE}/api/submissions?status=READY_FOR_UNDERWRITING`, { headers: { authorization: `Bearer ${uw}` } })).json();
  const pending = fresh.submissions.find((s: any) => s.stage === "human_review");
  if (pending) {
    const r7 = await fetch(`${BASE}/api/submissions/${pending.id}/sync-policy`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${as}` },
    });
    console.log(r7.status === 409 ? "✓ policy sync blocked before human decision (409)" : `✗ sync-before-decision got ${r7.status}`);
  }
}
main();
