import { randomUUID } from "node:crypto";
import { db, initDb } from "@/db";
import { llmStructured, UNTRUSTED_DATA_RULE } from "@/lib/llm";
import { recommendationSchema } from "@/agents/schemas";
import { actionFromOutcome } from "@/agents/appetite";
import { audit } from "@/lib/audit";
import type { ExtractedData } from "@/lib/types";

/**
 * Underwriting Recommendation Agent.
 * Consolidates validated data + appetite assessment + findings into an advisory
 * recommendation. The ACTION is constrained by the deterministic appetite roll-up
 * (code overrides the LLM if it deviates). The recommendation is advisory only —
 * a human decides.
 */

const SYSTEM = `You are the Underwriting Recommendation Agent for Tarnfield Commercial Insurance (property & GL for mid-sized US businesses). You prepare an advisory recommendation for a human underwriter — you never make the decision.

${UNTRUSTED_DATA_RULE}

Write for an experienced underwriter: concise, factual, every claim tied to the provided evidence. Do not invent facts. Summarize what was provided, what's missing, the appetite results (rule codes + outcomes), the required reviewing authority, and the recommended action.

The recommended action MUST be one of:
- "refer" if the appetite assessment contains a "referral_required" result (excluded industry, referral industry, exposure/limits exception, geographic or building review) — the human decides whether to decline, quote with exception, or escalate
- "need_info" if blockers/unanswered mandatory items prevent assessment (including unreconciled insured values)
- "quote" only if everything is within appetite, values are reconciled and nothing is missing
- "decline" is reserved for the human underwriter; do not use it unless the client addendum's autonomous-decline conditions apply (none do under guide v2 — excluded industries are referrals)`;

export async function recommendSubmission(input: {
  submission: any;
  data: ExtractedData;
  findings: { type: string; severity: string; message: string }[];
  assessments: { rule_code: string; rule_title: string; result: string; evidence: string; explanation: string }[];
  overallOutcome: string;
  hasBlockers: boolean;
}): Promise<{
  action: string;
  summary: string;
  rationale: string;
  risk_factors: string[];
  uncertainties: string[];
  verification_required: string[];
  action_overridden_by_code: boolean;
}> {
  const prompt = [
    `SUBMISSION ${input.submission.ref} — broker ${input.submission.broker_name} (${input.submission.broker_email})`,
    "",
    "EXTRACTED DATA:",
    JSON.stringify(
      {
        business_name: input.data.business_name,
        activities: input.data.business_activities,
        industry: input.data.industry_class,
        coverages: input.data.requested_coverages,
        start_date: input.data.policy_start_date,
        tiv: input.data.total_insured_value,
        employees: input.data.employees,
        revenue: input.data.annual_revenue,
        locations: input.data.locations,
        claims: input.data.claims_history,
      },
      null,
      1,
    ).slice(0, 9000),
    "",
    "VALIDATION FINDINGS:",
    input.findings.map((f) => `- [${f.severity}] ${f.type}: ${f.message}`).join("\n") || "- none",
    "",
    "APPETITE ASSESSMENT (deterministic, guide v1):",
    input.assessments.map((a) => `- ${a.rule_code} ${a.rule_title}: ${a.result} — ${a.evidence}`).join("\n") || "- none",
    "",
    `DETERMINISTIC OUTCOME: ${input.overallOutcome}. Allowed action: ${actionFromOutcome(input.overallOutcome, input.hasBlockers)} (use exactly this action).`,
    "",
    "Produce the structured recommendation now.",
  ].join("\n");

  const res = await llmStructured({ system: SYSTEM, prompt, schema: recommendationSchema });
  const allowed = actionFromOutcome(input.overallOutcome, input.hasBlockers);
  const overridden = res.data.action !== allowed;
  const action = allowed; // code always wins

  return {
    action,
    summary: res.data.summary,
    rationale: overridden ? `${res.data.rationale}\n(Note: agent suggested ${res.data.action}; action set to "${action}" by deterministic appetite roll-up.)` : res.data.rationale,
    risk_factors: res.data.risk_factors,
    uncertainties: res.data.uncertainties,
    verification_required: res.data.verification_required,
    action_overridden_by_code: overridden,
  };
}

export async function persistRecommendation(submissionId: string, rec: Awaited<ReturnType<typeof recommendSubmission>>, runId: string): Promise<void> {
  await initDb();
  await db().execute({
    sql: "INSERT INTO recommendations (id, submission_id, action, summary, rationale, risk_factors, uncertainties, agent_run_id, created_at) VALUES (?,?,?,?,?,?,?,?,?)",
    args: [
      "rec_" + randomUUID().replace(/-/g, "").slice(0, 12), submissionId, rec.action, rec.summary,
      rec.rationale, JSON.stringify(rec.risk_factors), JSON.stringify({ uncertainties: rec.uncertainties, verification: rec.verification_required, action_overridden_by_code: rec.action_overridden_by_code }),
      runId, Date.now(),
    ],
  });
  await db().execute({
    sql: "UPDATE submissions SET recommended_action = ? WHERE id = ?",
    args: [rec.action, submissionId],
  });
  await audit(submissionId, "agent", "recommendation", "Recommendation Agent", "recommendation.prepared", {
    action: rec.action,
    action_overridden_by_code: rec.action_overridden_by_code,
    advisory_only: true,
  });
}

