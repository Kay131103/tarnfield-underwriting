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
      await setStage(submissionId, "human_review", "ready");
      await db().execute({ sql: "UPDATE submissions SET process_finished_at = ? WHERE id = ?", args: [Date.now(), submissionId] });
      await audit(submissionId, "system", null, "Pipeline", "pipeline.ready_for_review", {});
      return { done: true, stage: "human_review", status: "ready" };
      return { done: true, stage: "human_review", status: "ready" };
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
    const meta: Record<string, { source_doc_id: string | null; source_ref: string | null; confidence: number | null }> = {
      business_name: { source_doc_id: appDoc?.id ?? null, source_ref: "application", confidence: null },
      locations: { source_doc_id: sheets.length ? docs.find((d: any) => d.kind === "sov")?.id ?? null : appDoc?.id ?? null, source_ref: "SOV/application", confidence: null },
      claims_history: { source_doc_id: claimsDoc?.id ?? appDoc?.id ?? null, source_ref: "claims doc", confidence: null },
      total_insured_value: { source_doc_id: appDoc?.id ?? null, source_ref: "application/SOV", confidence: null },
    };
    await saveExtracted(submissionId, extraction as unknown as ExtractedData, meta);
    // convenience columns for the dashboard
    await db().execute({
      sql: "UPDATE submissions SET business_name=?, industry_class=?, tiv_usd=?, broker_name=?, broker_email=?, broker_phone=? WHERE id=?",
      args: [
        extraction.business_name ?? "", extraction.industry_class ?? "",
        extraction.total_insured_value ?? null, sub.broker_name || extraction.broker_name || "",
        sub.broker_email || extraction.broker_email || "", extraction.broker_phone ?? "", submissionId,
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
    await setStage(submissionId, "extraction", "error");
    await db().execute({ sql: "UPDATE submissions SET status='error' WHERE id=?", args: [submissionId] });
    return { done: false, stage: "extraction", status: "error", message: result.error };
  }
  await setStage(submissionId, "extraction", "processing");
  return { done: false, stage: "extraction", status: "processing" };
}

async function runValidationStage(submissionId: string): Promise<StageResult> {
  await setStage(submissionId, "validation", "processing");
  const sub = await getSubmission(submissionId);
  const data = await loadExtracted(submissionId);
  const docs = await getDocuments(submissionId);
  const { suspicious } = await getSuspiciousFlags(submissionId);

  const findings = runDeterministicValidation(data, {
    hasApplicationDoc: docs.some((d: any) => d.kind === "application"),
    hasSovDoc: docs.some((d: any) => d.kind === "sov"),
    hasClaimsDoc: docs.some((d: any) => d.kind === "claims") || data.claims_history != null,
    duplicateOf: sub.is_duplicate_of ?? null,
    suspicious,
  });

  const blockers = findings.filter((f) => f.severity === "blocker").length;
  const warnings = findings.filter((f) => f.severity === "warning").length;
  await persistFindings(submissionId, findings);
  await db().execute({
    sql: "UPDATE submissions SET completeness = ?, status = 'processing' WHERE id = ?",
    args: [blockers > 0 ? "incomplete" : warnings > 0 ? "minor_issues" : "complete", submissionId],
  });

  // if blockers → draft info request automatically (agent), human sends it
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
      await setStage(submissionId, "validation", "error");
      await db().execute({ sql: "UPDATE submissions SET status='error' WHERE id=?", args: [submissionId] });
      return { done: false, stage: "validation", status: "error", message: result.error };
    }
    await setStage(submissionId, "validation", "processing");
    return { done: false, stage: "validation", status: "processing" };
  }
  await setStage(submissionId, "validation", "processing");
  return { done: false, stage: "validation", status: "processing" };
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
  await setStage(submissionId, "appetite", "processing");
  const data = await loadExtracted(submissionId);
  const result = await recordRun(submissionId, "appetite", async () => {
    const { overall } = await assessAppetite(submissionId, data);
    return `outcome ${overall}`;
  });
  if (!result.ok) {
    await setStage(submissionId, "appetite", "error");
    await db().execute({ sql: "UPDATE submissions SET status='error' WHERE id=?", args: [submissionId] });
    return { done: false, stage: "appetite", status: "error", message: result.error };
  }
  await setStage(submissionId, "appetite", "processing");
  return { done: false, stage: "appetite", status: "processing" };
}

async function runRecommendationStage(submissionId: string): Promise<StageResult> {
  await setStage(submissionId, "recommendation", "processing");
  const data = await loadExtracted(submissionId);
  const findings = await getFindings(submissionId);
  const assessments = await getAssessments(submissionId);
  const sub = await getSubmission(submissionId);
  const hasBlockers = findings.some((f) => f.severity === "blocker");
  const worst = assessments.reduce((w, a) => {
    const order = ["outside", "higher_authority", "cannot_assess", "within"];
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
    await setStage(submissionId, "recommendation", "error");
    await db().execute({ sql: "UPDATE submissions SET status='error' WHERE id=?", args: [submissionId] });
    return { done: false, stage: "recommendation", status: "error", message: result.error };
  }
  await setStage(submissionId, "recommendation", "processing");
  return { done: false, stage: "recommendation", status: "processing" };
}

/** Run the full pipeline (used by local evals/seeding; UI drives step-by-step). */
export async function processAll(submissionId: string, maxSteps = 8): Promise<StageResult> {
  let last: StageResult = { done: false, stage: "intake", status: "new" };
  for (let i = 0; i < maxSteps; i++) {
    last = await processStep(submissionId);
    if (last.done) return last;
    if (last.status === "error") return last;
  }
  return last;
}

export { rowsToData };


