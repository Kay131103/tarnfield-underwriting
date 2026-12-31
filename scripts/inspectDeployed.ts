import { loadEnv } from "./loadEnv";
loadEnv();
async function main() {
  const r = await fetch("https://tarnfield-underwriting.vercel.app/api/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "underwriter@tarnfield.com", password: "tarnfield" }),
  });
  const { token } = await r.json();
  const h = { authorization: `Bearer ${token}` };
  const subs = (await (await fetch("https://tarnfield-underwriting.vercel.app/api/submissions", { headers: h })).json()).submissions;
  const target = subs.find((s: any) => s.ref === "SUB-2026-0001");
  const d = (await (await fetch(`https://tarnfield-underwriting.vercel.app/api/submissions/${target.id}`, { headers: h })).json());
  console.log(target.ref, "| fields:", d.fields.length, "| populated:", d.fields.filter((f: any) => f.value_json && f.value_json !== "null").length);
  for (const r of d.agent_runs) console.log(" run:", r.agent, r.status, (r.error ?? r.output_summary ?? "").slice(0, 80));
  for (const f of d.fields.slice(0, 4)) console.log(" field:", f.key, "=", String(f.value_json).slice(0, 40), "| status:", f.status);
}
main();
