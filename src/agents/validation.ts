import { randomUUID } from "node:crypto";
import { db, initDb } from "@/db";
import { audit } from "@/lib/audit";
import { MANDATORY_FIELDS, type ExtractedData } from "@/lib/types";

/**
 * Validation Agent — deterministic checks + question generation.
 * No LLM: every finding is computed by code so it is reproducible and auditable.
 */

export interface Finding {
  type: "missing" | "conflict" | "calculation" | "duplicate" | "ambiguity" | "manual_verify";
  severity: "blocker" | "warning" | "info";
  message: string;
  evidence?: string;
}

export function runDeterministicValidation(
  data: ExtractedData,
  ctx: { hasApplicationDoc: boolean; hasSovDoc: boolean; hasClaimsDoc: boolean; duplicateOf: string | null; suspicious: string[] },
): Finding[] {
  const findings: Finding[] = [];

  // mandatory fields
  for (const key of MANDATORY_FIELDS) {
    const v = data[key];
    const missing =
      v == null || (Array.isArray(v) && v.length === 0) || (typeof v === "string" && v.trim() === "");
    if (missing) {
      findings.push({
        type: "missing",
        severity: "blocker",
        message: `Missing mandatory information: ${key.replaceAll("_", " ")}`,
        evidence: "not found in any submitted document",
      });
    }
  }
  if (!ctx.hasApplicationDoc) {
    findings.push({ type: "missing", severity: "blocker", message: "Application form document not attached", evidence: "no PDF application in submission" });
  }
  if (!ctx.hasSovDoc) {
    findings.push({ type: "missing", severity: "warning", message: "Schedule of values (SOV) spreadsheet not attached", evidence: "no spreadsheet in submission" });
  }
  if (data.claims_history == null && !ctx.hasClaimsDoc) {
    findings.push({
      type: "missing",
      severity: "warning", // the application usually carries a loss statement; chase the loss runs, don't hard-block
      message: "Claims history document (loss runs) not attached",
      evidence: "no claims document or extracted claims",
    });
  }

  // TIV vs location sum
  if (data.total_insured_value != null && data.locations?.length) {
    const sum = data.locations.reduce(
      (s, l) => s + (l.building_value ?? 0) + (l.contents_value ?? 0) + (l.business_interruption_value ?? 0),
      0,
    );
    const diff = Math.abs(sum - data.total_insured_value);
    const tol = Math.max(0.01 * data.total_insured_value, 1000);
    if (sum > 0 && diff > tol) {
      findings.push({
        type: "calculation",
        severity: "blocker",
        message: `Location values add up to $${sum.toLocaleString("en-US")} but stated TIV is $${data.total_insured_value.toLocaleString("en-US")} (${((diff / Math.max(sum, 1)) * 100).toFixed(1)}% difference)`,
        evidence: `Σ(locations) = ${sum.toLocaleString("en-US")} vs TIV = ${data.total_insured_value.toLocaleString("en-US")}`,
      });
    }
  }

  // TIV conflict between documents
  if (data.tiv_on_application != null && data.total_insured_value != null && data.tiv_on_application !== data.total_insured_value) {
    findings.push({
      type: "conflict",
      severity: "blocker",
      message: `Conflicting total insured values: application states $${data.tiv_on_application.toLocaleString("en-US")}, schedule states $${data.total_insured_value.toLocaleString("en-US")}`,
      evidence: "application.pdf vs SOV",
    });
  }

  // locations sanity
  for (const [i, l] of (data.locations ?? []).entries()) {
    if (!l.state) {
      findings.push({ type: "missing", severity: "warning", message: `Location ${i + 1}: state missing`, evidence: l.address ?? "location" });
    }
    if (!l.zip) {
      findings.push({ type: "manual_verify", severity: "info", message: `Location ${i + 1}: ZIP code missing`, evidence: `${l.city ?? ""}, ${l.state ?? ""}` });
    }
    if (l.year_built == null) {
      findings.push({ type: "manual_verify", severity: "warning", message: `Location ${i + 1}: construction year missing`, evidence: l.address ?? "location" });
    }
  }

  // duplicate
  if (ctx.duplicateOf) {
    findings.push({
      type: "duplicate",
      severity: "warning",
      message: `Possible duplicate of submission ${ctx.duplicateOf}`,
      evidence: "same broker, subject and identical attachments",
    });
  }

  // suspicious instructions embedded in documents
  for (const s of ctx.suspicious) {
    findings.push({
      type: "manual_verify",
      severity: "info",
      message: `Untrusted instruction-like text found in documents (ignored): "${s.slice(0, 140)}"`,
      evidence: "document content",
    });
  }

  return findings;
}

export function questionsFromFindings(findings: Finding[]): string[] {
  const qs: string[] = [];
  for (const f of findings.filter((x) => x.severity === "blocker")) {
    if (f.type === "missing") {
      const field = f.message.replace(/^Missing mandatory information: /, "");
      qs.push(`Could you provide the ${field}?`);
    } else if (f.type === "conflict" || f.type === "calculation") {
      qs.push(`${f.message} — could you confirm the correct figures?`);
    }
  }
  return [...new Set(qs)];
}

export async function persistFindings(submissionId: string, findings: Finding[]): Promise<void> {
  await initDb();
  await db().execute({ sql: "DELETE FROM findings WHERE submission_id = ? AND resolved_by IS NULL AND type != 'duplicate'", args: [submissionId] });
  for (const f of findings) {
    await db().execute({
      sql: "INSERT INTO findings (id, submission_id, type, severity, message, evidence, created_at) VALUES (?,?,?,?,?,?,?)",
      args: ["find_" + randomUUID().replace(/-/g, "").slice(0, 10), submissionId, f.type, f.severity, f.message, f.evidence ?? "", Date.now()],
    });
  }
  await audit(submissionId, "agent", "validation", "Validation Agent", "validation.completed", {
    counts: findings.reduce<Record<string, number>>((m, f) => ((m[f.severity] = (m[f.severity] ?? 0) + 1), m), {}),
  });
}

export async function hasBlockingFindings(submissionId: string): Promise<boolean> {
  const res = await db().execute({
    sql: "SELECT COUNT(*) n FROM findings WHERE submission_id = ? AND severity = 'blocker' AND resolved = 0",
    args: [submissionId],
  });
  return Number(res.rows[0].n) > 0;
}

