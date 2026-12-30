import { randomUUID } from "node:crypto";
import { db, initDb } from "@/db";
import {
  APPETITE_RULES_V2,
  APPETITE_VERSION,
  assessAll,
  overallOutcome,
  requiredAuthority,
  type AppetiteInput,
  type RuleAssessment,
} from "@/lib/appetite/rules";
import { audit } from "@/lib/audit";
import { reconcileValues, routingTiv, type ValueCheck } from "@/lib/reconciliation";
import type { ExtractedData } from "@/lib/types";

/**
 * Appetite Assessment Agent.
 * Rule evaluation is DETERMINISTIC (lib/appetite/rules.ts, guide v2) — the LLM
 * is never consulted for thresholds. Insured values are reconciled by
 * deterministic code before assessment; an unreconciled TIV routes to
 * cannot_assess.
 */

export async function assessAppetite(
  submissionId: string,
  data: ExtractedData,
  valueCheck: ValueCheck,
): Promise<{ assessments: RuleAssessment[]; overall: string; required_authority: string }> {
  await initDb();
  const input: AppetiteInput = {
    industry_class: data.industry_class ?? null,
    business_activities: data.business_activities ?? null,
    tiv_usd: data.total_insured_value ?? data.tiv_on_application ?? null,
    computed_property_tiv_cents: valueCheck.computed_total_cents,
    gl_limits_requested: data.gl_limits_requested
      ? { per_occurrence: data.gl_limits_requested.per_occurrence, aggregate: data.gl_limits_requested.aggregate }
      : null,
    locations: (data.locations ?? []).map((l) => ({
      address: l.address ?? "",
      city: l.city ?? "",
      state: l.state ?? "",
      county: l.county ?? undefined,
      building_value: l.building_value,
      contents_value: l.contents_value,
      business_interruption_value: l.business_interruption_value,
      year_built: l.year_built,
      construction_type: l.construction_type ?? null,
    })),
    claims: (data.claims_history ?? null)?.map((c) => ({ date: c.date ?? "", amount_paid: c.amount_paid, description: c.description ?? "" })) ?? null,
    claims_doc: data.claims_doc_issued_date ? { issued_date: data.claims_doc_issued_date, covers_years: null } : null,
    requested_coverages: data.requested_coverages ?? null,
  };
  const assessments = assessAll(APPETITE_RULES_V2, input).filter((a) => a.result !== "na" && a.result !== "within" || a.rule_code === "AUTH-LIMITS");
  const overall = overallOutcome(assessments);
  const authority = requiredAuthority(routingTiv(valueCheck));

  await db().execute({ sql: "DELETE FROM appetite_assessments WHERE submission_id = ?", args: [submissionId] });
  for (const a of assessments) {
    await db().execute({
      sql: "INSERT INTO appetite_assessments VALUES (?,?,?,?,?,?,?,?,?)",
      args: [
        "asmt_" + randomUUID().replace(/-/g, "").slice(0, 12), submissionId, a.rule_code,
        APPETITE_VERSION, a.rule_title, a.result, a.evidence, a.explanation, Date.now(),
      ],
    });
  }
  await audit(submissionId, "agent", "appetite", "Appetite Agent", "appetite.assessed", {
    overall,
    guide_version: APPETITE_VERSION,
    required_authority: authority,
    rules_evaluated: assessments.length,
    results: assessments.map((a) => `${a.rule_code}=${a.result}`),
    value_reconciliation: {
      computed_total_usd: valueCheck.computed_total_usd,
      verified: valueCheck.verified,
      conflicts: valueCheck.conflicts.length,
    },
  });
  return { assessments, overall, required_authority: authority };
}

/** Deterministic mapping from appetite outcome to the allowed recommendation action. */
export function actionFromOutcome(
  overall: string,
  hasBlockers: boolean,
): "quote" | "decline" | "refer" | "need_info" {
  if (hasBlockers) return "need_info";
  switch (overall) {
    case "referral_required":
      return "refer";
    case "cannot_assess":
      return "need_info";
    case "within":
      return "quote";
    default:
      return "need_info";
  }
}
