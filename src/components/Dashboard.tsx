"use client";

import { api, usd, TOKEN_KEY } from "@/lib/client";
import type { UserRow } from "@/lib/auth";
import { useCallback, useEffect, useState } from "react";

const SCENARIOS: { key: string; label: string }[] = [
  { key: "within_appetite", label: "Within appetite" },
  { key: "missing_info", label: "Missing info" },
  { key: "conflicting_values", label: "Conflicting values" },
  { key: "outside_appetite", label: "Outside appetite" },
  { key: "higher_authority", label: "Higher authority" },
  { key: "heavy_claims", label: "Heavy claims" },
  { key: "duplicate", label: "Duplicate" },
  { key: "malicious", label: "Injection attempt" },
  { key: "pre1970", label: "Old building" },
  { key: "food_service", label: "Restaurant" },
  { key: "location_limit", label: "Location limit" },
  { key: "minimal_email", label: "Email only" },
];

interface Sub {
  id: string;
  ref: string;
  received_at: number;
  broker_name: string;
  business_name: string;
  status: string;
  stage: string;
  completeness: string;
  tiv_usd: number | null;
  industry_class: string;
  decision: string | null;
  recommended_action: string | null;
  decided_at: number | null;
  is_duplicate_of: string | null;
  waiting_hours: number;
}

const STATUS_BADGE: Record<string, string> = {
  new: "bg-slate-200 text-slate-700",
  processing: "bg-blue-100 text-blue-800",
  needs_info: "bg-amber-100 text-amber-800",
  ready: "bg-emerald-100 text-emerald-800",
  decided: "bg-violet-100 text-violet-800",
  error: "bg-red-100 text-red-700",
};

const STAGE_LABEL: Record<string, string> = {
  intake: "Intake",
  extraction: "Extraction",
  validation: "Validation",
  appetite: "Appetite",
  recommendation: "Recommendation",
  human_review: "Ready for review",
  done: "Done",
};

export default function Dashboard({
  token,
  user,
  onOpen,
}: {
  token: string;
  user: UserRow;
  onOpen: (id: string) => void;
}) {
  const [subs, setSubs] = useState<Sub[]>([]);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [attention, setAttention] = useState(false);
  const [busy, setBusy] = useState("");
  const [progress, setProgress] = useState("");

  const load = useCallback(async () => {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (status) params.set("status", status);
    if (attention) params.set("attention", "true");
    const d = await api(token, "/api/submissions?" + params.toString());
    setSubs(d.submissions);
  }, [token, q, status, attention]);

  useEffect(() => {
    load();
  }, [load]);

  /** Seed all 12 demo scenarios (ingest only), then drive every pipeline step. */
  const seedAndProcess = async () => {
    setBusy("seeding");
    const ids: string[] = [];
    for (const s of SCENARIOS) {
      try {
        const d = await api(token, "/api/demo/seed", { method: "POST", body: JSON.stringify({ scenario: s.key }) });
        ids.push(d.id);
      } catch {
        /* scenario already present is fine */
      }
    }
    setBusy("processing");
    let step = 0;
    let active = ids;
    while (active.length && step < 40) {
      const next: string[] = [];
      for (const id of active) {
        try {
          const r = await api(token, `/api/submissions/${id}/process`, { method: "POST" });
          setProgress(`step ${step + 1}: ${r.stage} ${r.status}`);
          if (!r.done && r.status !== "error") next.push(id);
        } catch {
          /* leave for next pass */
        }
      }
      active = next;
      step++;
      await new Promise((res) => setTimeout(res, 300));
    }
    setBusy("");
    setProgress("");
    load();
  };

  const isAssistant = user.role === "assistant" || user.role === "admin";

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <input
          className="w-64 rounded-lg border border-slate-300 px-3 py-2 text-sm"
          placeholder="Search business, broker, ref…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <select
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
          value={status}
          onChange={(e) => setStatus(e.target.value)}
        >
          <option value="">All statuses</option>
          {Object.keys(STATUS_BADGE).map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-1.5 text-sm text-slate-600">
          <input type="checkbox" checked={attention} onChange={(e) => setAttention(e.target.checked)} />
          Needs attention
        </label>
        {isAssistant && (
          <button
            onClick={seedAndProcess}
            disabled={!!busy}
            className="ml-auto rounded-lg bg-blue-700 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
          >
            {busy ? busy + "…" : "Seed 12 demo submissions"}
          </button>
        )}
        {progress && <span className="text-xs text-slate-500">{progress}</span>}
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-[11px] uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-3 py-2">Ref</th>
              <th className="px-3 py-2">Business</th>
              <th className="px-3 py-2">Broker</th>
              <th className="px-3 py-2">Coverage</th>
              <th className="px-3 py-2">TIV</th>
              <th className="px-3 py-2">Status</th>
              <th className="px-3 py-2">Stage</th>
              <th className="px-3 py-2">AI action</th>
              <th className="px-3 py-2">Decision</th>
              <th className="px-3 py-2">Waiting</th>
            </tr>
          </thead>
          <tbody>
            {subs.map((s) => (
              <tr
                key={s.id}
                onClick={() => onOpen(s.id)}
                className="cursor-pointer border-t border-slate-100 hover:bg-blue-50/50"
              >
                <td className="px-3 py-2 font-mono text-xs">
                  {s.ref}
                  {s.is_duplicate_of && <span className="ml-1 rounded bg-amber-100 px-1 text-[10px] text-amber-700">dup</span>}
                </td>
                <td className="px-3 py-2">
                  <span className="font-medium">{s.business_name || "(extracting…)"}</span>
                  {s.industry_class && <span className="ml-1 text-xs text-slate-400">{s.industry_class}</span>}
                </td>
                <td className="px-3 py-2 text-slate-500">{s.broker_name}</td>
                <td className="px-3 py-2 text-xs text-slate-500">P&G+BI</td>
                <td className="px-3 py-2">{usd(s.tiv_usd)}</td>
                <td className="px-3 py-2">
                  <span className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${STATUS_BADGE[s.status] ?? "bg-slate-100"}`}>
                    {s.status}
                  </span>
                </td>
                <td className="px-3 py-2 text-xs text-slate-500">{STAGE_LABEL[s.stage] ?? s.stage}</td>
                <td className="px-3 py-2">
                  {s.recommended_action && (
                    <span className="rounded bg-blue-50 px-1.5 py-0.5 text-[11px] font-medium text-blue-800">
                      AI: {s.recommended_action}
                    </span>
                  )}
                </td>
                <td className="px-3 py-2">
                  {s.decision ? (
                    <span className="rounded bg-violet-50 px-1.5 py-0.5 text-[11px] font-semibold text-violet-800">
                      {s.decision}
                    </span>
                  ) : (
                    <span className="text-xs text-slate-300">—</span>
                  )}
                </td>
                <td className="px-3 py-2 text-xs text-slate-500">{s.waiting_hours.toFixed(1)}h</td>
              </tr>
            ))}
            {subs.length === 0 && (
              <tr>
                <td colSpan={10} className="px-3 py-10 text-center text-sm text-slate-400">
                  No submissions yet. {isAssistant ? "Use “Seed 12 demo submissions” or POST /api/ingest." : "Ask an assistant to seed demo data."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="text-[11px] text-slate-400">
        All data is synthetic demonstration data. AI recommendations are advisory only — a human underwriter makes every decision.
      </p>
    </div>
  );
}
