"use client";

import { api, usd, TOKEN_KEY } from "@/lib/client";
import { useEffect, useState } from "react";

/** Projected-capacity calculator (clearly labeled as projections). */
function ImpactCalculator() {
  const [remaining, setRemaining] = useState(15);
  const monthlySavings = (45 - remaining) * 1200 / 60; // hours
  const annual = monthlySavings * 12;
  const fte = monthlySavings / 160;
  return (
    <div className="rounded-lg bg-blue-50 p-3 text-left">
      <p className="text-[11px] font-semibold text-blue-900">Projected savings calculator</p>
      <label className="mt-1 block text-[11px] text-blue-800">
        Remaining assistant effort per submission: <strong>{remaining} min</strong>
        <input type="range" min={5} max={45} value={remaining} onChange={(e) => setRemaining(Number(e.target.value))} className="w-full" />
      </label>
      <p className="text-[11px] text-blue-900">
        Projected monthly savings: <strong>{monthlySavings.toFixed(0)} hrs</strong> · annual{" "}
        <strong>{annual.toFixed(0)} hrs</strong> ≈ <strong>{fte.toFixed(1)} FTE</strong> capacity
      </p>
    </div>
  );
}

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
    ["Avg AI pipeline (sum of agent steps)", m.avg_first_response_seconds.toFixed(1) + "s"],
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
        <p className="font-semibold text-slate-600">Business impact baseline (client estimates) — projections, not measured results</p>
        <div className="mt-2 grid grid-cols-4 gap-4 text-center">
          <div className="rounded-lg bg-slate-50 p-3">
            <p className="text-lg font-bold text-slate-700">900 hrs</p>
            <p className="text-[11px]">monthly manual effort<br />1,200 × 45 min</p>
          </div>
          <div className="rounded-lg bg-slate-50 p-3">
            <p className="text-lg font-bold text-slate-700">~10,800 hrs</p>
            <p className="text-[11px]">annualized manual effort</p>
          </div>
          <div className="rounded-lg bg-slate-50 p-3">
            <p className="text-lg font-bold text-slate-700">480 / 720</p>
            <p className="text-[11px]">incomplete vs complete<br />submissions per month</p>
          </div>
          <ImpactCalculator />
        </div>
        <p className="mt-2">
          The agent pipeline handles the mechanical first read (extraction, arithmetic, appetite checks); human review,
          clarification handling and decisions remain. Projections below assume remaining assistant effort per submission
          is reduced from 45 minutes — they are <strong>projected capacity savings, not measured results</strong> and not headcount recommendations.
        </p>
      </div>
      <div className="rounded-xl border border-slate-200 bg-white p-4 text-xs text-slate-500">
        <p className="font-semibold text-slate-600">Prototype vs manual process</p>
        <p>
          Measured on the synthetic dataset: the agent pipeline prepares a submission (extraction, validation, appetite, recommendation)
          in about {m.avg_first_response_seconds.toFixed(0)} seconds of agent work vs the client's ~3 working days for a first response. This is a
          prototype measurement on 12+ fictional submissions — it demonstrates the workflow, not a production time saving. Business
          impact projections belong to the client presentation, not these numbers.
        </p>
      </div>
    </div>
  );
}
