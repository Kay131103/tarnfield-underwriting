import { loadEnv } from "./loadEnv";
loadEnv();
async function main() {
  const BASE = "https://tarnfield-underwriting.vercel.app";
  const login = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "underwriter@tarnfield.com", password: "tarnfield" }),
  });
  const { token } = await login.json();
  const h = { "content-type": "application/json", authorization: `Bearer ${token}` };
  const subs = (await (await fetch(`${BASE}/api/submissions?status=REPROCESSING`, { headers: h })).json()).submissions;
  const s = subs[0];
  console.log("probing:", s.ref);
  const r = await fetch(`${BASE}/api/submissions/${s.id}/process`, { method: "POST", headers: h });
  const d = await r.json();
  console.log("result:", JSON.stringify(d));
  const d2 = (await (await fetch(`${BASE}/api/submissions/${s.id}`, { headers: h })).json());
  console.log("stage now:", d2.submission.stage, "| agent_runs:");
  for (const run of d2.agent_runs.slice(-3)) console.log("  ", run.agent, run.status, (run.error ?? "").slice(0, 60));
}
main();
