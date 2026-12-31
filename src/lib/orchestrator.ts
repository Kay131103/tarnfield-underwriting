import { randomUUID } from "node:crypto";
import { db, initDb } from "@/db";
import { audit } from "@/lib/audit";
import { FIELD_KEYS, type ExtractedData } from "@/lib/types";
import { extractSubmission } from "@/agents/extraction";
import { persistFindings, runDeterministicValidation, questionsFromFindings, type Finding } from "@/agents/validation";
import { assessAppetite, actionFromOutcome } from "@/agents/appetite";
import { recommendSubmission, persistRecommendation } from "@/agents/recommendation";
import { draftBrokerEmail, persistDraft } from "@/agents/comms";
import { extractSheets, getDocuments, getDocumentContent, getSubmission } from "@/lib/ingest";
import { reconcileValues, routingTiv, type ValueCheck } from "@/lib/reconciliation";
import { crossCheckLocations } from "@/lib/crosscheck";
import { requiredAuthority } from "@/lib/appetite/rules";
import type { SubmissionState } from "@/lib/state";

/**
 * Orchestrator — a deterministic stage machine. Each LLM-backed stage is wrapped
 * in an agent_run record (status, retries, tokens, timing) and everything is
 * audited. State is persisted after every stage so the pipeline is resumable and
 * the UI/evals can drive it one step at a time.
 */

export interface StageResult {
  done: boolean;
  stage: string;
  status: string;
  message?: string;
}

async function recordRun(
  submissionId: string,
  agent: string,
  fn: (runId: string) => Promise<string>,
): Promise<{ ok: true; output: string; runId: string } | { ok: false; error: string; runId: string }> {
  const runId = "run_" + randomUUID().replace(/-/g, "").slice(0, 12);
  const started = Date.now();
  await db().execute({
    sql: "INSERT INTO agent_runs (id, submission_id, agent, status, started_at) VALUES (?,?,?,?,?)",
    args: [runId, submissionId, agent, "running", started],
  });
  try {
    const output = await fn(runId);
    await db().execute({
      sql: "UPDATE agent_runs SET status='done', output_summary=?, finished_at=? WHERE id=?",
      args: [output.slice(0, 1000), Date.now(), runId],
    });
    return { ok: true, output, runId };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await db().execute({
      sql: "UPDATE agent_runs SET status='error', error=?, finished_at=? WHERE id=?",
      args: [msg.slice(0, 1000), Date.now(), runId],
    });
    await audit(submissionId, "agent", agent, `${agent} agent`, "agent.failed", { error: msg.slice(0, 300) });
    return { ok: false, error: msg, runId };
  }
}

async function setStage(submissionId: string, stage: string, status: string) {
  await db().execute({
    sql: "UPDATE submissions SET stage = ?, status = ? WHERE id = ?",
    args: [stage, status, submissionId],
  });
}

function rowsToData(submissionId: string): ExtractedData {
  return {} as ExtractedData; // replaced by loadExtracted below
}

export async function loadExtracted(submissionId: string): Promise<ExtractedData> {
  await initDb();
  const res = await db().execute({
    sql: "SELECT key, value_json FROM extracted_fields WHERE submission_id = ?",
    args: [submissionId],
  });
  const data: any = {};
  for (const r of res.rows) {
    const row = r as any;
    try {
      data[row.key] = row.value_json == null ? null : JSON.parse(row.value_json);
    } catch {
      data[row.key] = null;
    }
  }
  return data as ExtractedData;
}

export async function saveExtracted(submissionId: string, data: ExtractedData, meta: Record<string, { source_doc_id: string | null; source_ref: string | null; confidence: number | null }>): Promise<void> {
  await initDb();
  for (const key of FIELD_KEYS) {
    const value = data[key];
    const m = meta[key] ?? { source_doc_id: null, source_ref: null, confidence: null };
    const isMissing = value == null || (Array.isArray(value) && value.length === 0) || (typeof value === "string" && value.trim() === "");
    await db().execute({
      sql: `INSERT INTO extracted_fields (id, submission_id, key, value_json, status, confidence, source_doc_id, source_ref, updated_at)
            VALUES (?,?,?,?,?,?,?,?,?)
            ON CONFLICT(submission_id, key) DO UPDATE SET value_json=excluded.value_json, status=excluded.status,
              confidence=excluded.confidence, source_doc_id=excluded.source_doc_id, source_ref=excluded.source_ref, updated_at=excluded.updated_at`,
      args: [
        "fld_" + randomUUID().replace(/-/g, "").slice(0, 12),
        submissionId,
        key,
        value == null ? null : JSON.stringify(value),
        isMissing ? "missing" : "extracted",
        m.confidence,
        m.source_doc_id,
        m.source_ref,
        Date.now(),
      ],
    });
  }
}

export async function getFindings(submissionId: string): Promise<Finding[]> {
  const res = await db().execute({
    sql: "SELECT type, severity, message, evidence FROM findings WHERE submission_id = ? AND resolved = 0",
    args: [submissionId],
  });
  return res.rows as any[];
}

export async function getAssessments(submissionId: string) {
  const res = await db().execute({
    sql: "SELECT rule_code, rule_title, result, evidence, explanation FROM appetite_assessments WHERE submission_id = ?",
    args: [submissionId],
  });
  return res.rows as any[];
}

/** Run exactly one pending stage. Returns done=true when the pipeline finished. */
export async function processStep(submissionId: string): Promise<StageResult> {
  const sub = await getSubmission(submissionId);
  if (!sub) return { done: true, stage: "missing", status: "error", message: "Submission not found" };
  const stage = sub.stage as string;

  switch (stage) {
    case "intake":
      return runExtraction(submissionId);
    case "extraction":
      return runValidationStage(submissionId);
    case "validation":
      return runAppetiteStage(submissionId);
    case "appetite":
      return runRecommendationStage(submissionId);
    case "recommendation":
      await setStage(submissionId, "human_review", "READY_FOR_UNDERWRITING");
      await db().execute({ sql: "UPDATE submissions SET process_finished_at = ? WHERE id = ?", args: [Date.now(), submissionId] });
      await audit(submissionId, "system", null, "Pipeline", "pipeline.ready_for_review", {});
      return { done: true, stage: "human_review", status: "READY_FOR_UNDERWRITING" };
    case "human_review":
    case "done":
      return { done: true, stage, status: sub.status };
    default:
      return runExtraction(submissionId);
  }
}

async function runExtraction(submissionId: string): Promise<StageResult> {
  await db().execute({ sql: "UPDATE submissions SET status='processing' WHERE id=?", args: [submissionId] });
  const sub = await getSubmission(submissionId);
  const docs = await getDocuments(submissionId);
  const { sheets } = await extractSheets(submissionId);
  const appDoc = docs.find((d: any) => d.kind === "application");
  const claimsDoc = docs.find((d: any) => d.kind === "claims");
  const appPdf = appDoc ? (await getDocumentContent(appDoc.id))?.content : undefined;
  const claimsPdf = !appPdf && claimsDoc ? (await getDocumentContent(claimsDoc.id))?.content : undefined;

  const result = await recordRun(submissionId, "extraction", async () => {
    const extraction = await extractSubmission({
      emailSubject: sub.email_subject,
      emailBody: sub.email_body,
      applicationPdf: appPdf,
      claimsPdf,
      sheets,
    });
    // deterministic cross-check of location data against the parsed spreadsheet
    const cc = crossCheckLocations(extraction, sheets);
    if (cc.corrections.length && cc.locations) {
      (extraction as any).locations = cc.locations.map((l) => ({
        ...l,
        source_ref: (l as any).source_ref ?? "SOV.xlsx (cross-checked)",
      }));
      extraction.uncertain_fields = [...new Set([...(extraction.uncertain_fields ?? []), ...cc.uncertain_fields.map((u) => u.split(" (")[0])])];
      extraction.conflicting_values = [...new Set([...(extraction.conflicting_values ?? []), ...cc.conflicting_fields.map((c) => c.split(" (")[0])])];
    }
    const meta: Record<string, { source_doc_id: string | null; source_ref: string | null; confidence: number | null }> = {
      business_name: { source_doc_id: appDoc?.id ?? null, source_ref: "application", confidence: null },
      locations: { source_doc_id: sheets.length ? docs.find((d: any) => d.kind === "sov")?.id ?? null : appDoc?.id ?? null, source_ref: "SOV/application", confidence: null },
      claims_history: { source_doc_id: claimsDoc?.id ?? appDoc?.id ?? null, source_ref: "claims doc", confidence: null },
      total_insured_value: { source_doc_id: appDoc?.id ?? null, source_ref: "application/SOV", confidence: null },
    };
    await saveExtracted(submissionId, extraction as unknown as ExtractedData, meta);
    // convenience columns for the dashboard
    await db().execute({
      sql: "UPDATE submissions SET business_name=?, industry_class=?, tiv_usd=?, broker_name=?, broker_email=?, broker_phone=?, policy_start_date=? WHERE id=?",
      args: [
        extraction.business_name ?? "", extraction.industry_class ?? "",
        extraction.total_insured_value ?? null, sub.broker_name || extraction.broker_name || "",
        sub.broker_email || extraction.broker_email || "", extraction.broker_phone ?? "",
        extraction.policy_start_date ?? null, submissionId,
      ],
    });
    await audit(submissionId, "agent", "extraction", "Extraction Agent", "extraction.completed", {
      missing: extraction.missing_fields,
      uncertain: extraction.uncertain_fields,
      conflicting: extraction.conflicting_values,
      suspicious_instructions: extraction.suspicious_instructions,
      locations: extraction.locations?.length ?? 0,
      claims: extraction.claims_history?.length ?? 0,
    });
    return `extracted ${FIELD_KEYS.filter((k) => (extraction as any)[k] != null).length}/${FIELD_KEYS.length} fields`;
  });

  if (!result.ok) {
    // rewind the pointer so the next /process call re-runs the FAILED stage
    await setStage(submissionId, "intake", "PROCESSING_FAILED");
    await db().execute({ sql: "UPDATE submissions SET status='PROCESSING_FAILED' WHERE id=?", args: [submissionId] });
    return { done: false, stage: "extraction", status: "PROCESSING_FAILED", message: result.error };
  }
  await setStage(submissionId, "extraction", "PROCESSING");
  return { done: false, stage: "extraction", status: "PROCESSING" };
}

async function runValidationStage(submissionId: string): Promise<StageResult> {
  await setStage(submissionId, "validation", "PROCESSING");
  const sub = await getSubmission(submissionId);
  const data = await loadExtracted(submissionId);
  const docs = await getDocuments(submissionId);
  const { suspicious } = await getSuspiciousFlags(submissionId);

  // deterministic insured-value reconciliation (client's highest-priority safeguard)
  const valueCheck = reconcileValues(data);
  const reconFindings = reconciliationFindings(valueCheck);

  const findings = [
    ...reconFindings,
    ...runDeterministicValidation(data, {
      hasApplicationDoc: docs.some((d: any) => d.kind === "application"),
      hasSovDoc: docs.some((d: any) => d.kind === "sov"),
      hasClaimsDoc: docs.some((d: any) => d.kind === "claims") || data.claims_history != null,
      duplicateOf: sub.is_duplicate_of ?? null,
      suspicious,
    }),
  ];

  // persist reconciliation result on the submission
  await db().execute({
    sql: "UPDATE submissions SET computed_tiv_cents = ?, value_verified = ?, required_authority = ? WHERE id = ?",
    args: [valueCheck.computed_total_cents, valueCheck.verified ? 1 : 0, requiredAuthority(routingTiv(valueCheck)), submissionId],
  });

  const blockers = findings.filter((f) => f.severity === "blocker").length;
  const warnings = findings.filter((f) => f.severity === "warning").length;
  await persistFindings(submissionId, findings);
  await db().execute({
    sql: "UPDATE submissions SET completeness = ?, status = ? WHERE id = ?",
    args: [blockers > 0 ? "incomplete" : warnings > 0 ? "minor_issues" : "complete", "NEEDS_ASSISTANT_REVIEW", submissionId],
  });
  await audit(submissionId, "system", null, "Pipeline", "value.reconciliation", {
    computed_total_usd: valueCheck.computed_total_usd,
    declared: valueCheck.declared,
    conflicts: valueCheck.conflicts.length,
    duplicate_locations: valueCheck.duplicate_locations,
    verified: valueCheck.verified,
  });

  // if blockers → draft info request automatically (agent), human approves & sends
  if (blockers > 0) {
    const questions = questionsFromFindings(findings);
    const result = await recordRun(submissionId, "comms", async () => {
      const draft = await draftBrokerEmail({
        brokerName: sub.broker_name,
        brokerEmail: sub.broker_email,
        businessName: data.business_name ?? null,
        ref: sub.ref,
        questions,
        missingDocs: findings.filter((f) => f.message.includes("not attached") || f.message.includes("not provided")).map((f) => f.message),
      });
      await persistDraft(submissionId, draft, "system:draft");
      await audit(submissionId, "agent", "comms", "Broker Comms Agent", "draft.prepared", { subject: draft.subject, questions: draft.questions.length });
      return `draft prepared (${draft.questions.length} questions)`;
    });
    if (!result.ok) {
      await setStage(submissionId, "extraction", "PROCESSING_FAILED");
      await db().execute({ sql: "UPDATE submissions SET status='PROCESSING_FAILED' WHERE id=?", args: [submissionId] });
      return { done: false, stage: "validation", status: "PROCESSING_FAILED", message: result.error };
    }
    await db().execute({ sql: "UPDATE submissions SET status = 'AWAITING_BROKER_APPROVAL' WHERE id = ?", args: [submissionId] });
  }
  await setStage(submissionId, "validation", "PROCESSING");
  return { done: false, stage: "validation", status: "PROCESSING" };
}

/** Deterministic findings from insured-value reconciliation. */
function reconciliationFindings(check: ValueCheck): Finding[] {
  const out: Finding[] = [];
  for (const c of check.conflicts) {
    out.push({
      type: "conflict",
      severity: "blocker",
      message: `Insured value discrepancy: ${c.a.label} = ${c.a.value != null ? "$" + c.a.value.toLocaleString("en-US") : "?"} vs ${c.b.label} = ${c.b.value != null ? "$" + c.b.value.toLocaleString("en-US") : "?"} (Δ $${c.delta_usd.toLocaleString("en-US")}) — broker must confirm the correct figure before this submission can be quoted`,
      evidence: `${c.a.source_ref} vs ${c.b.source_ref}`,
    });
  }
  for (const d of check.duplicate_locations) {
    out.push({
      type: "conflict",
      severity: "blocker",
      message: `Duplicate location rows detected for "${d}" — confirm the correct schedule entry with the broker`,
      evidence: "SOV location schedule",
    });
  }
  if (check.missing_component_values > 0) {
    out.push({
      type: "manual_verify",
      severity: "warning",
      message: `${check.missing_component_values} location(s) missing insured component values (building/contents/BI)`,
      evidence: "SOV/application",
    });
  }
  return out;
}

async function getSuspiciousFlags(submissionId: string): Promise<{ suspicious: string[] }> {
  const res = await db().execute({
    sql: "SELECT payload_json FROM audit_events WHERE submission_id = ? AND event = 'extraction.completed' ORDER BY seq DESC LIMIT 1",
    args: [submissionId],
  });
  if (!res.rows[0]) return { suspicious: [] };
  try {
    const payload = JSON.parse((res.rows[0] as any).payload_json);
    return { suspicious: payload.suspicious_instructions ?? [] };
  } catch {
    return { suspicious: [] };
  }
}

async function runAppetiteStage(submissionId: string): Promise<StageResult> {
  await setStage(submissionId, "appetite", "PROCESSING");
  const data = await loadExtracted(submissionId);
  const valueCheck = reconcileValues(data);
  const result = await recordRun(submissionId, "appetite", async () => {
    const { overall } = await assessAppetite(submissionId, data, valueCheck);
    return `outcome ${overall}`;
  });
  if (!result.ok) {
    await setStage(submissionId, "validation", "PROCESSING_FAILED");
    await db().execute({ sql: "UPDATE submissions SET status='PROCESSING_FAILED' WHERE id=?", args: [submissionId] });
    return { done: false, stage: "appetite", status: "PROCESSING_FAILED", message: result.error };
  }
  await setStage(submissionId, "appetite", "PROCESSING");
  return { done: false, stage: "appetite", status: "PROCESSING" };
}

async function runRecommendationStage(submissionId: string): Promise<StageResult> {
  await setStage(submissionId, "recommendation", "PROCESSING");
  const data = await loadExtracted(submissionId);
  const findings = await getFindings(submissionId);
  const assessments = await getAssessments(submissionId);
  const sub = await getSubmission(submissionId);
  const hasBlockers = findings.some((f) => f.severity === "blocker");
  const worst = assessments.reduce((w, a) => {
    const order = ["referral_required", "cannot_assess", "within"];
    return order.indexOf(a.result) < order.indexOf(w) ? a.result : w;
  }, "within");

  const result = await recordRun(submissionId, "recommendation", async (runId) => {
    const rec = await recommendSubmission({
      submission: sub,
      data,
      findings,
      assessments,
      overallOutcome: worst,
      hasBlockers,
    });
    await persistRecommendation(submissionId, rec, runId);
    return `action ${rec.action}${rec.action_overridden_by_code ? " (code override)" : ""}`;
  });
  if (!result.ok) {
    await setStage(submissionId, "appetite", "PROCESSING_FAILED");
    await db().execute({ sql: "UPDATE submissions SET status='PROCESSING_FAILED' WHERE id=?", args: [submissionId] });
    return { done: false, stage: "recommendation", status: "PROCESSING_FAILED", message: result.error };
  }
  await setStage(submissionId, "recommendation", "PROCESSING");
  return { done: false, stage: "recommendation", status: "PROCESSING" };
}

/** Run the full pipeline (used by local evals/seeding; UI drives step-by-step). */
export async function processAll(submissionId: string, maxSteps = 8): Promise<StageResult> {
  let last: StageResult = { done: false, stage: "intake", status: "RECEIVED" };
  for (let i = 0; i < maxSteps; i++) {
    last = await processStep(submissionId);
    if (last.done) return last;
    if (last.status === "PROCESSING_FAILED") return last;
  }
  return last;
}


