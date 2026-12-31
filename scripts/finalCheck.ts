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
  const counts: Record<string, number> = {};
  for (const s of subs) counts[s.status] = (counts[s.status] || 0) + 1;
  console.log("submissions:", subs.length, JSON.stringify(counts));
  for (const s of [...subs].sort((a, b) => a.ref.localeCompare(b.ref))) {
    const name = (s.business_name || "?").slice(0, 32);
    console.log(
      s.ref, "|", name.padEnd(32), "| TIV", String(s.tiv_usd ?? "—").padStart(10),
      "| AI:", (s.recommended_action ?? "—").padEnd(9), "| auth:", s.required_authority,
    );
  }
}
main();
