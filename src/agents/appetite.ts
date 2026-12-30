import { randomUUID } from "node:crypto";
import { db, initDb } from "@/db";
import { APPETITE_RULES_V1, APPETITE_VERSION, assessAll, overallOutcome, type AppetiteInput, type RuleAssessment } from "@/lib/appetite/rules";
import { audit } from "@/lib/audit";
import type { ExtractedData } from "@/lib/types";

/**
 * Appetite Assessment Agent.
 * The rule evaluation itself is DETERMINISTIC (lib/appetite/rules.ts) — the LLM
 * is not consulted for thresholds. This module persists the assessment with
 * evidence and records the guide version used.
 */

export async function assessAppetite(submissionId: string, data: ExtractedData): Promise<{ assessments: RuleAssessment[]; overall: string }> {
  await initDb();
  const input: AppetiteInput = {
    industry_class: data.industry_class ?? null,
    business_activities: data.business_activities ?? null,
    tiv_usd: data.total_insured_value ?? null,
    locations: (data.locations ?? []).map((l) => ({
      address: l.address ?? "",
      city: l.city ?? "",
      state: l.state ?? "",
      county: l.county ?? undefined,
      building_value: l.building_value,
      contents_value: l.contents_value,
      business_interruption_value: l.business_interruption_value,
      year_built: l.year_built,
    })),
    claims: (data.claims_history ?? null)?.map((c) => ({ date: c.date ?? "", amount_paid: c.amount_paid, description: c.description ?? "" })) ?? null,
    requested_coverages: data.requested_coverages ?? null,
  };
  const assessments = assessAll(APPETITE_RULES_V1, input).filter((a) => a.result !== "na");
  const overall = overallOutcome(assessments);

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
    rules_evaluated: assessments.length,
    results: assessments.map((a) => `${a.rule_code}=${a.result}`),
  });
  return { assessments, overall };
}

/** Deterministic mapping from appetite outcome to the allowed recommendation action. */
export function actionFromOutcome(overall: string, hasBlockers: boolean): "quote" | "decline" | "refer" | "need_info" {
  if (hasBlockers) return "need_info";
  switch (overall) {
    case "outside":
      return "decline";
    case "higher_authority":
      return "refer";
    case "cannot_assess":
      return "need_info";
    default:
      return "quote";
  }
}

