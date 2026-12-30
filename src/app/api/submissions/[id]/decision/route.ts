import { db, initDb } from "@/db";
import { requireUser, errorResponse } from "@/lib/auth";
import { auditHuman } from "@/lib/audit";
import { assertTransition, type SubmissionState } from "@/lib/state";
import { AUTHORITY_RANK, requiredAuthority, type Authority } from "@/lib/appetite/rules";
import { loadExtracted } from "@/lib/orchestrator";
import { reconcileValues, routingTiv } from "@/lib/reconciliation";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/submissions/[id]/decision — THE human decision endpoint.
 *
 * Server-enforced safeguards:
 *  - authenticated session with the `underwriter` role (assistants → 403);
 *  - AUTHORITY (client-confirmed, deterministic): an underwriter may approve a
 *    QUOTE only if their authority covers the submission's required reviewing
 *    authority (standard ≤ $10M, senior ≤ $50M, CUO > $50M). Insufficient
 *    authority can still REFER. No LLM can change authority routing.
 *  - referral is a recorded human decision that may initiate higher-authority
 *    review; the original referral and rationale are preserved;
 *  - a non-empty rationale is required; decisions are final (409 on re-decision);
 *  - an immutable decision snapshot (info available, AI recommendation,
 *    authority, values) is stored with the decision.
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireUser(req, ["underwriter"]);
    await initDb();
    const { id } = await ctx.params;
    const body = await req.json().catch(() => ({}));
    const { action, rationale } = body;

    if (!["quote", "decline", "refer"].includes(action)) {
      return NextResponse.json({ error: "action must be quote | decline | refer" }, { status: 400 });
    }
    if (!rationale || String(rationale).trim().length < 10) {
      return NextResponse.json({ error: "A decision rationale of at least 10 characters is required." }, { status: 400 });
    }

    const sub = await db().execute({ sql: "SELECT * FROM submissions WHERE id = ?", args: [id] });
    const row = sub.rows[0] as any;
    if (!row) return NextResponse.json({ error: "Not found" }, { status: 404 });
    // Decisions are final — EXCEPT a REFERRED submission may receive a follow-up
    // decision from a higher-authority reviewer (the original referral and its
    // rationale remain preserved in the audit trail).
    if (row.decided_by && row.status !== "REFERRED") {
      return NextResponse.json(
        { error: `Submission already decided by ${row.decided_by}. Decisions are final; contact compliance for corrections.` },
        { status: 409 },
      );
    }
    const followUpFromReferral = row.status === "REFERRED" && !!row.decided_by;
    if (row.stage === "intake" || row.stage === "extraction") {
      return NextResponse.json({ error: "Pipeline has not prepared this submission yet." }, { status: 409 });
    }

    // state machine: decision transitions only from review-eligible states
    const from = row.status as SubmissionState;
    const to = ({ quote: "QUOTE_APPROVED", decline: "DECLINED", refer: "REFERRED" } as const)[action as "quote" | "decline" | "refer"];
    try {
      assertTransition(from, to);
    } catch {
      return NextResponse.json(
        { error: `Cannot decide from state ${from}. The submission must be ready for underwriting review.` },
        { status: 409 },
      );
    }

    // AUTHORITY (deterministic, backend-enforced)
    const data = await loadExtracted(id);
    const check = reconcileValues(data);
    const tiv = routingTiv(check) ?? row.tiv_usd ?? null;
    const required = requiredAuthority(tiv);
    const userAuthority = (user.authority ?? "standard") as Authority;
    if (action === "quote" && AUTHORITY_RANK[userAuthority] < AUTHORITY_RANK[required]) {
      await auditHuman(user, id, "decision.authority_blocked", {
        action,
        required_authority: required,
        user_authority: userAuthority,
        tiv_usd: tiv,
      });
      return NextResponse.json(
        {
          error: `Authority insufficient: this submission (TIV $${(tiv ?? 0).toLocaleString("en-US")}) requires ${required} authority; you may still REFER it to ${required} review.`,
          code: "AUTHORITY_INSUFFICIENT",
          required_authority: required,
          user_authority: userAuthority,
        },
        { status: 403 },
      );
    }

    const rec = await db().execute({
      sql: "SELECT action FROM recommendations WHERE submission_id = ? ORDER BY created_at DESC LIMIT 1",
      args: [id],
    });
    const recAction = rec.rows[0] ? ((rec.rows[0] as any).action as string) : null;
    const override = recAction != null && recAction !== action;

    // immutable decision snapshot (what the decider saw)
    const snapshot = {
      decided_at: Date.now(),
      reviewer: { id: user.id, name: user.name, role: user.role, authority: userAuthority },
      required_authority: required,
      action,
      rationale: String(rationale).trim(),
      ai_recommended_action: recAction,
      override,
      insured_value: {
        computed_total_usd: check.computed_total_usd,
        verified: check.verified,
        declared: check.declared,
        conflicts: check.conflicts.length,
      },
      extracted_summary: {
        business_name: data.business_name,
        industry_class: data.industry_class,
        coverages: data.requested_coverages,
        locations: data.locations?.length ?? 0,
        claims: data.claims_history?.length ?? 0,
        tiv_declared: data.total_insured_value,
      },
      open_blockers: (
        await db().execute({ sql: "SELECT type, message FROM findings WHERE submission_id = ? AND severity = 'blocker' AND resolved = 0", args: [id] })
      ).rows.map((r: any) => r.message),
    };

    await db().execute({
      sql: `UPDATE submissions SET decision = ?, decision_rationale = ?, decision_snapshot = ?, decided_by = ?, decided_at = ?,
            assigned_underwriter_id = COALESCE(assigned_underwriter_id, ?), status = ?, stage = 'done' WHERE id = ?`,
      args: [action, String(rationale).trim(), JSON.stringify(snapshot), `${user.name} (${user.role}, ${userAuthority})`, Date.now(), user.id, to, id],
    });

    await auditHuman(user, id, followUpFromReferral ? "decision.followup_from_referral" : "decision.made", {
      action,
      rationale: String(rationale).trim(),
      required_authority: required,
      user_authority: userAuthority,
      accepted_recommendation: !override,
      override,
      ai_recommended_action: recAction,
      prior_referral_by: followUpFromReferral ? row.decided_by : undefined,
      prior_referral_rationale: followUpFromReferral ? row.decision_rationale : undefined,
      snapshot,
    });

    return NextResponse.json({ ok: true, action, override, decided_by: user.name, required_authority: required });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function GET() {
  return NextResponse.json({ error: "Use POST" }, { status: 405 });
}
