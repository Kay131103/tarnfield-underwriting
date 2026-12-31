"use client";

import { api, usd, TOKEN_KEY } from "@/lib/client";
import type { UserRow } from "@/lib/auth";
import { useCallback, useEffect, useState } from "react";

interface Detail {
  submission: any;
  documents: any[];
  fields: any[];
  findings: any[];
  assessments: any[];
  recommendation: any;
  agent_runs: any[];
  drafts: any[];
  questions: any[];
  audit: any[];
  policy_record: any;
}

const TABS = ["overview", "documents", "appetite", "recommendation", "broker", "audit"] as const;
type Tab = (typeof TABS)[number];

/** PDF viewer with a short-lived signed ticket (iframes cannot send Authorization headers). */
function DocViewer({ token, docId }: { token: string; docId: string }) {
  const [src, setSrc] = useState<string | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    let alive = true;
    api(token, `/api/documents/${docId}/ticket`, { method: "POST" })
      .then((d) => { if (alive) setSrc(d.url); })
      .catch((e) => setErr(e.message));
    return () => { alive = false; };
  }, [token, docId]);
  if (err) return <p className="p-6 text-xs text-red-600">{err}</p>;
  if (!src) return <p className="p-10 text-center text-xs text-slate-400">Loading document…</p>;
  return <iframe src={src} className="h-[560px] w-full rounded-lg border border-slate-200" title="document" />;
}

const FIELD_LABELS: Record<string, string> = {  business_name: "Business name",
  business_activities: "Business activities",
  industry_class: "Industry class",
  broker_name: "Broker name",
  broker_email: "Broker email",
  broker_phone: "Broker phone",
  requested_coverages: "Coverages requested",
  policy_start_date: "Policy start date",
  locations: "Locations",
  total_insured_value: "Total insured value",
  tiv_on_application: "TIV on application",
  claims_history: "Claims history",
  employees: "Employees",
  annual_revenue: "Annual revenue",
  notes: "Notes",
};

const RESULT_COLOR: Record<string, string> = {
  within: "text-emerald-700 bg-emerald-50",
  referral_required: "text-amber-700 bg-amber-50",
  outside: "text-red-700 bg-red-50",
  higher_authority: "text-amber-700 bg-amber-50",
  cannot_assess: "text-slate-700 bg-slate-100",
  na: "text-slate-400 bg-slate-50",
};

/** Authority implications of unreconciled values (addendum: routing is deterministic). */
function authorityFor(tiv: number | null | undefined): string {
  if (tiv == null) return "unknown";
  if (tiv <= 10_000_000) return "standard underwriter (≤$10M)";
  if (tiv <= 50_000_000) return "senior underwriter ($10M–$50M)";
  return "Chief Underwriting Officer (>$50M)";
}

function AuthorityImplications({ fields }: { fields: any[] }) {
  const get = (k: string) => {
    const f = fields.find((x: any) => x.key === k);
    return f?.value_json ? JSON.parse(f.value_json) : null;
  };
  const computed = get("locations");
  const computedTotal = Array.isArray(computed)
    ? computed.reduce((s: number, l: any) => s + (l.building_value ?? 0) + (l.contents_value ?? 0) + (l.business_interruption_value ?? 0), 0)
    : null;
  const appTiv = get("tiv_on_application");
  const readings: [string, number | null][] = [
    ["deterministic sum of scheduled location values", computedTotal],
    ["application form value", appTiv],
  ];
  const distinct = new Map<string, number | null>();
  for (const [label, v] of readings) if (v != null && v > 0) distinct.set(authorityFor(v), v);
  if (distinct.size < 2) return null;
  return (
    <div className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs">
      <p className="font-semibold text-amber-900">⚠ Authority implications of the unresolved value conflict</p>
      <ul className="mt-1 space-y-0.5 text-amber-800">
        {[...distinct.entries()].map(([auth, v]) => (
          <li key={auth}>
            ${v!.toLocaleString("en-US")} → would require <strong>{auth}</strong>
          </li>
        ))}
      </ul>
      <p className="mt-1 text-amber-700">Authority routing stays deterministic; the conflict must be resolved with the broker first.</p>
    </div>
  );
}

function fmtValue(key: string, v: any): string {
  if (v == null) return "—";
  if (key === "total_insured_value" || key === "tiv_on_application") return usd(Number(v));
  if (Array.isArray(v)) {
    if (key === "locations")
      return v
        .map(
          (l: any, i: number) =>
            `Loc ${i + 1}: ${l.address ?? ""}, ${l.city ?? ""}, ${l.state ?? ""} — bldg ${usd(l.building_value)}, contents ${usd(l.contents_value)}, BI ${usd(l.business_interruption_value)} (built ${l.year_built ?? "?"})`,
        )
        .join("\n");
    if (key === "claims_history")
      return v
        .map((c: any) => `${c.date ?? "?"} — ${c.description ?? ""} — ${usd(c.amount_paid)} (${c.status ?? ""})`)
        .join("\n");
    return v.join(", ");
  }
  if (typeof v === "string" && v.length > 120) return v;
  return String(v);
}

export default function Workspace({
  token,
  user,
  submissionId,
  canDecide,
  canWork,
  onBack,
}: {
  token: string;
  user: UserRow;
  submissionId: string;
  canDecide: boolean;
  canWork: boolean;
  onBack: () => void;
}) {
  const [d, setD] = useState<Detail | null>(null);
  const [tab, setTab] = useState<Tab>("overview");
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [rationale, setRationale] = useState("");
  const [decision, setDecision] = useState("");
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const [docView, setDocView] = useState<{ id: string; isPdf: boolean } | null>(null);
  const [draft, setDraft] = useState<{ id: string; subject: string; body: string } | null>(null);

  const load = useCallback(async () => {
    const detail = await api(token, `/api/submissions/${submissionId}`);
    setD(detail);
    const latest = detail.drafts?.[0];
    if (latest) setDraft({ id: latest.id, subject: latest.subject, body: latest.body });
  }, [token, submissionId]);

  useEffect(() => {
    load();
  }, [load]);

  if (!d) return <p className="p-10 text-sm text-slate-400">Loading…</p>;
  const s = d.submission;
  const blockers = d.findings.filter((f: any) => f.severity === "blocker" && !f.resolved);
  const valueConflict = blockers.some((f: any) => f.type === "conflict" || f.type === "calculation");
  const rec = d.recommendation;
  const uncertainties = rec ? JSON.parse(rec.risk_factors ? rec.risk_factors : "[]") : [];
  const extra = rec?.uncertainties ? JSON.parse(rec.uncertainties) : { uncertainties: [], verification: [] };

  const runStep = async (all: boolean) => {
    setBusy(all ? "Processing pipeline…" : "Running next step…");
    setMsg("");
    try {
      if (all) {
        for (let i = 0; i < 8; i++) {
          const r = await api(token, `/api/submissions/${submissionId}/process`, { method: "POST" });
          setMsg(`${r.stage} → ${r.status}`);
          if (r.done || r.status === "error") break;
        }
      } else {
        const r = await api(token, `/api/submissions/${submissionId}/process`, { method: "POST" });
        setMsg(`${r.stage} → ${r.status}`);
      }
      await load();
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy("");
    }
  };

  const saveCorrections = async () => {
    if (!Object.keys(edits).length) return;
    setBusy("Saving corrections…");
    try {
      const corrections: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(edits)) {
        const field = d.fields.find((f: any) => f.key === k);
        let parsed: unknown = v;
        try {
          const orig = field?.value_json ? JSON.parse(field.value_json) : null;
          if (Array.isArray(orig)) parsed = JSON.parse(v);
          else if (orig != null && typeof orig === "number") parsed = Number(v);
          else if (orig != null && typeof orig === "boolean") parsed = v === "true";
        } catch {
          parsed = v;
        }
        corrections[k] = parsed;
      }
      await api(token, `/api/submissions/${submissionId}/fields`, {
        method: "PATCH",
        body: JSON.stringify({ corrections }),
      });
      setEdits({});
      setMsg("Corrections saved (original AI values preserved in audit trail).");
      await load();
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy("");
    }
  };

  const submitDecision = async (action: string) => {
    setBusy(`Recording ${action}…`);
    try {
      await api(token, `/api/submissions/${submissionId}/decision`, {
        method: "POST",
        body: JSON.stringify({ action, rationale, accepted_recommendation: rec ? action === rec.action : false }),
      });
      setMsg(`Decision recorded: ${action}`);
      await load();
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy("");
    }
  };

  const sendDraft = async () => {
    if (!draft) return;
    setBusy("Saving draft…");
    try {
      await api(token, `/api/submissions/${submissionId}/draft`, {
        method: "PATCH",
        body: JSON.stringify({ draft_id: draft.id, subject: draft.subject, body: draft.body }),
      });
      await api(token, `/api/submissions/${submissionId}/draft`, {
        method: "PUT",
        body: JSON.stringify({ draft_id: draft.id }),
      });
      setMsg("Info request sent to broker (simulated, audited).");
      await load();
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy("");
    }
  };

  const syncPolicy = async () => {
    setBusy("Syncing to policy system…");
    try {
      const r = await api(token, `/api/submissions/${submissionId}/sync-policy`, { method: "POST" });
      setMsg(`Synced to ${r.external_ref} (simulated policy system).`);
      await load();
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy("");
    }
  };

  const processing = s.status === "processing" || s.stage === "intake";
  const showProcessControls = canWork && s.status !== "decided";

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <button onClick={onBack} className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-100">
          ← Dashboard
        </button>
        <span className="font-mono text-xs text-slate-500">{s.ref}</span>
        <span className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${
          { new: "bg-slate-200", processing: "bg-blue-100 text-blue-800", needs_info: "bg-amber-100 text-amber-800", ready: "bg-emerald-100 text-emerald-800", decided: "bg-violet-100 text-violet-800", error: "bg-red-100 text-red-700" }[s.status as string] ?? "bg-slate-100"
        }`}>{s.status}</span>
        <span className="text-xs text-slate-400">stage: {s.stage}</span>
        {s.is_duplicate_of && (
          <span className="rounded bg-amber-100 px-1.5 text-[11px] text-amber-800">possible duplicate of {s.is_duplicate_of}</span>
        )}
        {showProcessControls && (
          <div className="ml-auto flex gap-2">
            <button onClick={() => runStep(false)} disabled={!!busy} className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs hover:bg-slate-100 disabled:opacity-50">
              Run next step
            </button>
            <button onClick={() => runStep(true)} disabled={!!busy} className="rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50">
              Run full pipeline
            </button>
          </div>
        )}
      </div>

      {msg && <p className="rounded-lg bg-blue-50 px-3 py-2 text-xs text-blue-800">{msg}</p>}
      {busy && <p className="text-xs text-slate-500">{busy}</p>}

      {/* header summary */}
      <div className="grid grid-cols-4 gap-3 rounded-xl border border-slate-200 bg-white p-4">
        <div>
          <p className="text-[11px] uppercase text-slate-400">Business</p>
          <p className="text-sm font-semibold">{s.business_name || "—"}</p>
          <p className="text-xs text-slate-500">{s.industry_class || "unclassified"}</p>
        </div>
        <div>
          <p className="text-[11px] uppercase text-slate-400">Broker</p>
          <p className="text-sm">{s.broker_name || "—"}</p>
          <p className="text-xs text-slate-500">{s.broker_email}</p>
        </div>
        <div>
          <p className="text-[11px] uppercase text-slate-400">TIV</p>
          <p className="text-sm font-semibold">{usd(s.tiv_usd)}</p>
          <p className="text-xs text-slate-500">completeness: {s.completeness}</p>
        </div>
        <div>
          <p className="text-[11px] uppercase text-slate-400">AI recommendation</p>
          <p className="text-sm font-semibold">{s.recommended_action ?? "pending"}</p>
          {s.decision && <p className="text-xs text-violet-700">Human decision: {s.decision} ({s.decided_by})</p>}
        </div>
      </div>

      {/* tabs */}
      <div className="flex gap-1 text-sm">
        {TABS.map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`rounded-md px-3 py-1.5 capitalize ${tab === t ? "bg-slate-800 text-white" : "text-slate-600 hover:bg-slate-200"}`}
          >
            {t === "broker" ? "broker comms" : t}
            {t === "overview" && blockers.length > 0 && (
              <span className="ml-1 rounded-full bg-red-500 px-1.5 text-[10px] text-white">{blockers.length}</span>
            )}
          </button>
        ))}
      </div>

      {/* OVERVIEW */}
      {tab === "overview" && (
        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <h3 className="mb-2 flex items-center justify-between text-sm font-semibold">
              Extracted information
              {canWork && <span className="text-[11px] font-normal text-slate-400">edit & save (originals kept in audit)</span>}
            </h3>
            <div className="space-y-2">
              {d.fields.map((f: any) => (
                <div key={f.id} className="rounded-lg border border-slate-100 p-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-medium text-slate-600">{FIELD_LABELS[f.key] ?? f.key}</p>
                    <span className={`rounded px-1.5 py-0.5 text-[10px] ${
                      ({ extracted: "bg-emerald-50 text-emerald-700", missing: "bg-red-50 text-red-600", uncertain: "bg-amber-50 text-amber-700", conflicting: "bg-red-100 text-red-700" } as Record<string, string>)[f.status] ?? "bg-slate-100"
                    }`}>{f.status}</span>
                  </div>
                  {canWork && !s.decided_by ? (
                    <textarea
                      className="mt-1 w-full rounded border border-slate-200 px-2 py-1 font-mono text-[11px]"
                      rows={f.key === "locations" || f.key === "claims_history" ? 3 : 1}
                      value={edits[f.key] ?? f.value_json ?? ""}
                      onChange={(e) => setEdits((p) => ({ ...p, [f.key]: e.target.value }))}
                    />
                  ) : (
                    <p className="mt-1 whitespace-pre-wrap font-mono text-[11px]">{fmtValue(f.key, f.value_json == null ? null : JSON.parse(f.value_json))}</p>
                  )}
                  <p className="mt-1 text-[10px] text-slate-400">
                    source:{" "}
                    {f.source_doc_id && /p\.\s*\d+/.test(f.source_ref ?? "") ? (
                      <a
                        className="text-blue-700 underline"
                        href={`/api/documents/${f.source_doc_id}#page=${(/p\.\s*(\d+)/.exec(f.source_ref) ?? [])[1] ?? 1}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {f.source_ref}
                      </a>
                    ) : (
                      (f.source_ref ?? "—")
                    )}
                    {f.original_value_json && <span className="ml-2 text-amber-600">human-corrected (AI original preserved)</span>}
                  </p>
                </div>
              ))}
              {canWork && !s.decided_by && Object.keys(edits).length > 0 && (
                <button onClick={saveCorrections} disabled={!!busy} className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white">
                  Save {Object.keys(edits).length} correction(s)
                </button>
              )}
            </div>
          </div>

          <div className="space-y-3">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <h3 className="mb-2 text-sm font-semibold">Validation findings</h3>
              {d.findings.filter((f: any) => !f.resolved).length === 0 ? (
                <p className="text-xs text-emerald-600">No open findings.</p>
              ) : (
                <ul className="space-y-1.5">
                  {d.findings.filter((f: any) => !f.resolved).map((f: any) => (
                    <li key={f.id} className="flex gap-2 text-xs">
                      <span className={`rounded px-1 py-0.5 text-[10px] font-medium ${
                        ({ blocker: "bg-red-100 text-red-700", warning: "bg-amber-100 text-amber-700", info: "bg-slate-100 text-slate-600" } as Record<string, string>)[f.severity]
                      }`}>{f.severity}</span>
                      <span>
                        {f.message}
                        {f.evidence && <span className="block text-[10px] text-slate-400">{f.evidence}</span>}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <h3 className="mb-2 text-sm font-semibold">Agent execution</h3>
              <ul className="space-y-1 text-[11px]">
                {d.agent_runs.map((r: any) => (
                  <li key={r.id} className="flex items-center gap-2">
                    <span className={`rounded px-1 text-[10px] ${r.status === "done" ? "bg-emerald-50 text-emerald-700" : r.status === "error" ? "bg-red-50 text-red-600" : "bg-slate-100"}`}>{r.status}</span>
                    <span className="font-medium">{r.agent}</span>
                    <span className="text-slate-400">{r.output_summary ?? r.error ?? ""}</span>
                    <span className="ml-auto text-slate-300">{((r.finished_at ?? Date.now()) - r.started_at) / 1000 | 0}s</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}

      {/* DOCUMENTS */}
      {tab === "documents" && (
        <div className="grid grid-cols-[280px_1fr] gap-3">
          <div className="rounded-xl border border-slate-200 bg-white p-3">
            <h3 className="mb-2 text-sm font-semibold">Original documents</h3>
            <ul className="space-y-2 text-xs">
              <li className="rounded-lg border border-slate-100 p-2">
                <p className="font-medium">Covering email</p>
                <p className="mt-1 text-slate-500">{s.email_subject}</p>
                <button className="mt-1 text-blue-700 underline" onClick={() => setDocView({ id: "email", isPdf: false })}>view</button>
              </li>
              {d.documents.map((doc: any) => (
                <li key={doc.id} className="rounded-lg border border-slate-100 p-2">
                  <p className="font-medium">{doc.filename}</p>
                  <p className="text-slate-400">
                    {doc.kind} · {(doc.size / 1024).toFixed(0)} KB · sha256 {String(doc.sha256).slice(0, 10)}…
                  </p>
                  <button
                    className="mt-1 text-blue-700 underline"
                    onClick={() => setDocView({ id: doc.id, isPdf: doc.mime.includes("pdf") })}
                  >
                    view
                  </button>
                </li>
              ))}
            </ul>
          </div>
          <div className="min-h-[560px] rounded-xl border border-slate-200 bg-white p-3">
            {!docView ? (
              <p className="p-10 text-center text-xs text-slate-400">Select a document to view the original.</p>
            ) : docView.id === "email" ? (
              <pre className="whitespace-pre-wrap rounded-lg bg-slate-50 p-4 text-xs">{s.email_body}</pre>
            ) : docView.isPdf ? (
              <DocViewer token={token} docId={docView.id} />
            ) : (
              <p className="p-6 text-xs text-slate-500">
                Spreadsheet preview: <a className="text-blue-700 underline" href={`/api/documents/${docView.id}?download=1`}>download file</a>
              </p>
            )}
          </div>
        </div>
      )}

      {/* APPETITE */}
      {tab === "appetite" && (
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <h3 className="mb-1 text-sm font-semibold">Appetite guide assessment (guide v1 — deterministic rules)</h3>
          <p className="mb-3 text-[11px] text-slate-400">Rule evaluation is code, not an LLM. All rules are documented fictional assumptions in the README.</p>
          <ul className="space-y-2">
            {d.assessments.map((a: any) => (
              <li key={a.id} className="flex gap-3 rounded-lg border border-slate-100 p-2 text-xs">
                <span className={`rounded px-2 py-0.5 font-medium ${RESULT_COLOR[a.result]}`}>{a.result}</span>
                <div>
                  <p className="font-semibold">{a.rule_code} — {a.rule_title}</p>
                  <p className="text-slate-600">{a.evidence}</p>
                  <p className="text-slate-400">{a.explanation}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* RECOMMENDATION */}
      {tab === "recommendation" && (
        <div className="grid grid-cols-[1fr_320px] gap-3">
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            {rec ? (
              <>
                <div className="mb-3 flex items-center gap-2">
                  <span className="rounded-lg bg-blue-100 px-2 py-1 text-sm font-bold text-blue-900">AI recommends: {rec.action}</span>
                  <span className="text-[11px] text-slate-400">advisory only</span>
                </div>
                <p className="text-sm">{rec.summary}</p>
                <p className="mt-2 whitespace-pre-wrap text-xs text-slate-600">{rec.rationale}</p>
                <div className="mt-3 grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <p className="font-semibold text-slate-600">Risk factors</p>
                    <ul className="list-disc pl-4 text-slate-500">
                      {(uncertainties as string[]).map((x, i) => <li key={i}>{x}</li>)}
                    </ul>
                  </div>
                  <div>
                    <p className="font-semibold text-slate-600">Uncertainties / verification</p>
                    <ul className="list-disc pl-4 text-slate-500">
                      {[...(extra.uncertainties ?? []), ...(extra.verification ?? [])].map((x: string, i: number) => <li key={i}>{x}</li>)}
                    </ul>
                  </div>
                </div>
                {valueConflict && <AuthorityImplications fields={d.fields} />}
              </>
            ) : (
              <p className="text-xs text-slate-400">No recommendation yet — run the pipeline.</p>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <h3 className="text-sm font-semibold">Human decision</h3>
            {s.decided_by ? (
              <div className="mt-2 rounded-lg bg-violet-50 p-3 text-xs text-violet-900">
                <p className="font-semibold uppercase">{s.decision}</p>
                <p className="mt-1">{s.decision_rationale}</p>
                <p className="mt-1 text-violet-500">by {s.decided_by} at {new Date(s.decided_at).toLocaleString("en-US")}</p>
                {d.policy_record && (
                  <button onClick={syncPolicy} className="mt-2 rounded bg-violet-700 px-2 py-1 text-white">Re-sync to policy system</button>
                )}
                {!d.policy_record && canWork && (
                  <button onClick={syncPolicy} disabled={!!busy} className="mt-2 rounded bg-blue-700 px-2 py-1 text-white">
                    Push to policy system (simulated)
                  </button>
                )}
              </div>
            ) : canDecide ? (
              <>
                <p className="mt-1 text-[11px] text-slate-400">
                  Only underwriters can decide (server-enforced). Assistants see this panel disabled.
                </p>
                <div className="mt-2 flex gap-2">
                  {["quote", "decline", "refer"].map((a) => (
                    <button
                      key={a}
                      onClick={() => setDecision(a)}
                      className={`flex-1 rounded-lg border px-2 py-1.5 text-xs font-semibold capitalize ${
                        decision === a ? "border-blue-700 bg-blue-50 text-blue-800" : "border-slate-300"
                      }`}
                    >
                      {a}
                    </button>
                  ))}
                </div>
                {rec && decision !== rec.action && decision && (
                  <p className="mt-1 text-[10px] text-amber-600">Note: overriding the AI recommendation ({rec.action}) — recorded in the audit trail.</p>
                )}
                <textarea
                  className="mt-2 h-24 w-full rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
                  placeholder="Decision rationale (required, min 10 chars)…"
                  value={rationale}
                  onChange={(e) => setRationale(e.target.value)}
                />
                <div className="mt-2 flex gap-2">
                  {rec && (
                    <button
                      onClick={() => { setDecision(rec.action); setRationale(`Accepting AI recommendation: ${rec.summary}`); }}
                      className="rounded-lg border border-slate-300 px-2 py-1 text-[11px]"
                    >
                      Accept AI recommendation
                    </button>
                  )}
                  <button
                    onClick={() => decision && submitDecision(decision)}
                    disabled={!decision || rationale.trim().length < 10 || !!busy}
                    className="ml-auto rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
                  >
                    Record decision
                  </button>
                </div>
              </>
            ) : (
              <p className="mt-2 rounded-lg bg-slate-100 p-3 text-xs text-slate-500">
                Your role ({user.role}) cannot make decisions — server enforces this. Underwriters decide here.
              </p>
            )}
          </div>
        </div>
      )}

      {/* BROKER COMMS */}
      {tab === "broker" && (
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-sm font-semibold">Broker information request (draft by Broker Comms Agent — human reviews & sends)</h3>
            {canWork && !s.decided_by && (
              <button onClick={() => api(token, `/api/submissions/${submissionId}/draft`, { method: "POST" }).then(load)} className="rounded border border-slate-300 px-2 py-1 text-[11px]">
                Regenerate draft
              </button>
            )}
          </div>
          {draft ? (
            <>
              <input
                className="w-full rounded border border-slate-200 px-2 py-1 text-xs font-medium"
                value={draft.subject}
                disabled={!canWork || !!s.decided_by}
                onChange={(e) => setDraft({ ...draft, subject: e.target.value })}
              />
              <textarea
                className="mt-2 h-56 w-full rounded border border-slate-200 px-2 py-1 font-mono text-[11px]"
                value={draft.body}
                disabled={!canWork || !!s.decided_by}
                onChange={(e) => setDraft({ ...draft, body: e.target.value })}
              />
              {canWork && !s.decided_by && (
                <button onClick={sendDraft} disabled={!!busy} className="mt-2 rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white">
                  Send to broker (simulated)
                </button>
              )}
              <p className="mt-1 text-[10px] text-slate-400">
                Drafts are prepared by the agent, editable by assistants, and only "sent" by a human action. Sending sets the submission to awaiting-info.
              </p>
            </>
          ) : (
            <p className="text-xs text-slate-400">No draft — generated automatically when blockers are found.</p>
          )}
        </div>
      )}

      {/* AUDIT */}
      {tab === "audit" && (
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <h3 className="mb-2 text-sm font-semibold">Audit trail (chronological, append-only)</h3>
          <ol className="space-y-1.5 border-l-2 border-slate-200 pl-4">
            {d.audit.map((a: any) => (
              <li key={a.seq} className="text-xs">
                <span className="text-slate-400">{new Date(a.at).toLocaleString("en-US")}</span>{" "}
                <span className={`rounded px-1 text-[10px] ${a.actor_type === "human" ? "bg-violet-100 text-violet-800" : a.actor_type === "agent" ? "bg-blue-100 text-blue-800" : "bg-slate-100"}`}>
                  {a.actor_type}
                </span>{" "}
                <span className="font-medium">{a.event}</span>{" "}
                <span className="text-slate-500">({a.actor_name})</span>
                <details className="ml-2 inline">
                  <summary className="inline cursor-pointer text-blue-700">payload</summary>
                  <pre className="ml-2 whitespace-pre-wrap rounded bg-slate-50 p-2 text-[10px]">{JSON.stringify(JSON.parse(a.payload_json), null, 1)}</pre>
                </details>
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
}
