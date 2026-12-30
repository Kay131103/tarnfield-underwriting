import { db, initDb } from "@/db";
import { requireUser, errorResponse } from "@/lib/auth";
import { auditHuman } from "@/lib/audit";
import { loadExtracted } from "@/lib/orchestrator";
import { syncToPolicySystem, type SyncType } from "@/lib/policy/adapter";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/submissions/[id]/sync-policy — push validated data into the SIMULATED
 * policy administration system via the integration adapter.
 *
 * Body: { type?: "submission_draft" | "decision", simulate_failure?: boolean }
 *  - submission_draft: allowed after pipeline preparation (P1 validated draft sync);
 *  - decision: requires a recorded human decision (server-enforced);
 *  - idempotent per type; retries increment the attempt counter;
 *  - simulate_failure=true makes the FIRST attempt fail (demo scenario 14).
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireUser(req, ["assistant", "underwriter"]);
    await initDb();
    const { id } = await ctx.params;
    const body = await req.json().catch(() => ({}));
    const type: SyncType = body.type === "submission_draft" ? "submission_draft" : "decision";

    const sub = await db().execute({ sql: "SELECT * FROM submissions WHERE id = ?", args: [id] });
    const row = sub.rows[0] as any;
    if (!row) return NextResponse.json({ error: "Not found" }, { status: 404 });

    if (type === "decision" && !row.decided_by) {
      return NextResponse.json({ error: "A human decision is required before decision synchronization." }, { status: 409 });
    }
    if (type === "submission_draft" && row.stage === "intake") {
      return NextResponse.json({ error: "Pipeline has not prepared this submission yet." }, { status: 409 });
    }

    const data = await loadExtracted(id);
    const payload: Record<string, unknown> =
      type === "decision"
        ? {
            submission_ref: row.ref,
            decision: row.decision,
            decided_by: row.decided_by,
            decided_at: row.decided_at,
            decision_rationale: row.decision_rationale,
            insured: {
              name: data.business_name,
              activities: data.business_activities,
              industry_class: data.industry_class,
              employees: data.employees,
              annual_revenue: data.annual_revenue,
            },
            broker: { name: row.broker_name, email: row.broker_email },
            coverage: {
              requested: data.requested_coverages,
              policy_start_date: data.policy_start_date,
              total_insured_value: data.total_insured_value,
              computed_total_usd: row.computed_tiv_cents != null ? row.computed_tiv_cents / 100 : null,
              locations: data.locations,
              claims_history: data.claims_history,
            },
          }
        : {
            submission_ref: row.ref,
            insured: {
              name: data.business_name,
              activities: data.business_activities,
              industry_class: data.industry_class,
            },
            broker: { name: row.broker_name, email: row.broker_email },
            coverage: {
              requested: data.requested_coverages,
              policy_start_date: data.policy_start_date,
              total_insured_value: data.total_insured_value,
              locations: data.locations,
            },
          };

    const result = await syncToPolicySystem(id, row.ref, type, payload, {
      actorId: user.id,
      actorName: `${user.name} (${user.role})`,
      simulateFailure: body.simulate_failure === true,
    });

    if (result.ok && type === "decision") {
      await db().execute({ sql: "UPDATE submissions SET policy_synced_at = ? WHERE id = ?", args: [Date.now(), id] });
    }
    await auditHuman(user, id, result.ok ? "policy.sync_triggered" : "policy.retry_triggered", {
      type,
      external_ref: result.external_ref,
      attempt: result.attempts,
    });

    return NextResponse.json(result, { status: result.ok ? 200 : 502 });
  } catch (e) {
    return errorResponse(e);
  }
}

/** GET — current sync status for the submission. */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    await requireUser(req);
    await initDb();
    const { id } = await ctx.params;
    const res = await db().execute({ sql: "SELECT * FROM policy_records WHERE submission_id = ?", args: [id] });
    return NextResponse.json({ records: res.rows });
  } catch (e) {
    return errorResponse(e);
  }
}
