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
  const runs = await (await fetch(`${BASE}/api/audit?q=agent.failed`, { headers: { authorization: `Bearer ${token}` } })).json();
  for (const e of runs.events.slice(0, 3)) {
    const p = JSON.parse(e.payload_json);
    console.log(e.submission_id, "|", JSON.stringify(p).slice(0, 400));
  }
}
main();
