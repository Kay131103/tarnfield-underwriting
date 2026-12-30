import { randomUUID } from "node:crypto";
import { db, initDb } from "@/db";
import { requireUser, errorResponse } from "@/lib/auth";
import { auditHuman } from "@/lib/audit";
import { loadExtracted } from "@/lib/orchestrator";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/submissions/[id]/sync-policy — push the validated submission data and
 * the human decision into the SIMULATED policy administration system.
 * Only allowed after a human decision exists (server-enforced).
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireUser(req, ["assistant", "underwriter"]);
    await initDb();
    const { id } = await ctx.params;
    const sub = await db().execute({ sql: "SELECT * FROM submissions WHERE id = ?", args: [id] });
    const row = sub.rows[0] as any;
    if (!row) return NextResponse.json({ error: "Not found" }, { status: 404 });
    if (!row.decided_by) {
      return NextResponse.json({ error: "A human decision is required before policy-system transfer." }, { status: 409 });
    }
    const data = await loadExtracted(id);
    const externalRef = `PS-${row.ref.replace("SUB-", "")}`;
    const payload = {
      external_ref: externalRef,
      system: "Tarnfield Policy Manager (simulated)",
      submission_ref: row.ref,
      decision: row.decision,
      decided_by: row.decided_by,
      decided_at: row.decided_at,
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
        locations: data.locations,
        claims_history: data.claims_history,
      },
    };
    await db().execute({
      sql: "INSERT INTO policy_records (id, submission_id, external_ref, payload_json, synced_by, synced_at) VALUES (?,?,?,?,?,?)",
      args: ["pol_" + randomUUID().replace(/-/g, "").slice(0, 10), id, externalRef, JSON.stringify(payload), user.id, Date.now()],
    });
    await db().execute({ sql: "UPDATE submissions SET policy_synced_at = ? WHERE id = ?", args: [Date.now(), id] });
    await auditHuman(user, id, "policy.synced", {
      external_ref: externalRef,
      target: "simulated policy administration system",
      decision: row.decision,
    });
    return NextResponse.json({ ok: true, external_ref: externalRef, payload });
  } catch (e) {
    return errorResponse(e);
  }
}
