"use client";

import { api, usd, TOKEN_KEY } from "@/lib/client";
import { useEffect, useState } from "react";

export default function Metrics({ token }: { token: string }) {
  const [m, setM] = useState<any>(null);

  useEffect(() => {
    api(token, "/api/metrics").then(setM);
  }, [token]);

  if (!m) return <p className="p-10 text-sm text-slate-400">Loading…</p>;

  const cards: [string, string][] = [
    ["Submissions processed", String(m.submission_volume)],
    ["Pending human review", String(m.pending_review)],
    ["Incomplete", String(m.incomplete)],
    ["Decided", String(m.decided)],
    ["Recommendation override rate", (m.recommendation_override_rate * 100).toFixed(0) + "%"],
    ["Human correction events", String(m.human_correction_events)],
    ["Agent runs", String(m.agent_runs)],
    ["Agent failure rate", (m.agent_failure_rate * 100).toFixed(0) + "%"],
    ["Avg agent step time", m.avg_agent_seconds.toFixed(1) + "s"],
    ["Avg AI processing time", m.avg_first_response_seconds.toFixed(1) + "s"],
  ];

  return (
    <div className="space-y-3">
      <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">{m.label} — volumes and timings reflect the synthetic demo dataset, not production traffic.</p>
      <div className="grid grid-cols-5 gap-3">
        {cards.map(([label, value]) => (
          <div key={label} className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-[11px] uppercase tracking-wide text-slate-400">{label}</p>
            <p className="mt-1 text-xl font-bold">{value}</p>
          </div>
        ))}
      </div>
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <p className="mb-2 text-sm font-semibold">Decision mix</p>
        <div className="flex gap-4 text-sm">
          {Object.entries(m.decision_mix as Record<string, number>).map(([k, v]) => (
            <span key={k} className="rounded bg-violet-50 px-3 py-1 text-violet-800">
              {k}: <strong>{v}</strong>
            </span>
          ))}
          {Object.keys(m.decision_mix).length === 0 && <span className="text-xs text-slate-400">No decisions recorded yet.</span>}
        </div>
      </div>
      <div className="rounded-xl border border-slate-200 bg-white p-4 text-xs text-slate-500">
        <p className="font-semibold text-slate-600">Prototype vs manual process</p>
        <p>
          Measured on the synthetic dataset: the agent pipeline prepares a submission (extraction → validation → appetite → recommendation)
          in about {m.avg_first_response_seconds.toFixed(0)} seconds vs the client's ~3 working days for a first response. This is a
          prototype measurement on 12 fictional submissions — it demonstrates the workflow, not a production time saving. Business
          impact projections belong to the client presentation, not these numbers.
        </p>
      </div>
    </div>
  );
}
