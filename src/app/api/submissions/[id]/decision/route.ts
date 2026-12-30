import { db, initDb } from "@/db";
import { requireUser, errorResponse } from "@/lib/auth";
import { auditHuman } from "@/lib/audit";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/submissions/[id]/decision — THE human decision endpoint.
 *
 * Server-enforced safeguards (requireUser):
 *  - only users with the `underwriter` role (or admin) can call it;
 *  - assistants, compliance and unauthenticated callers get 401/403;
 *  - agents never call this endpoint: no agent code path references it;
 *  - a non-empty rationale is required;
 *  - decisions are recorded immutably in the audit trail.
 * Body: { action: "quote" | "decline" | "refer", rationale, accepted_recommendation?: boolean }
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireUser(req, ["underwriter"]);
    await initDb();
    const { id } = await ctx.params;
    const body = await req.json().catch(() => ({}));
    const { action, rationale, accepted_recommendation } = body;

    if (!["quote", "decline", "refer"].includes(action)) {
      return NextResponse.json({ error: "action must be quote | decline | refer" }, { status: 400 });
    }
    if (!rationale || String(rationale).trim().length < 10) {
      return NextResponse.json({ error: "A decision rationale of at least 10 characters is required." }, { status: 400 });
    }

    const sub = await db().execute({ sql: "SELECT * FROM submissions WHERE id = ?", args: [id] });
    const row = sub.rows[0] as any;
    if (!row) return NextResponse.json({ error: "Not found" }, { status: 404 });
    if (row.decided_by) {
      return NextResponse.json({ error: `Submission already decided by ${row.decided_by}. Decisions are final; contact compliance for corrections.` }, { status: 409 });
    }
    if (row.stage === "intake" || row.stage === "extraction") {
      return NextResponse.json({ error: "Pipeline has not prepared this submission yet." }, { status: 409 });
    }

    const rec = await db().execute({
      sql: "SELECT action FROM recommendations WHERE submission_id = ? ORDER BY created_at DESC LIMIT 1",
      args: [id],
    });
    const recAction = rec.rows[0] ? ((rec.rows[0] as any).action as string) : null;
    const override = recAction != null && recAction !== action;

    await db().execute({
      sql: `UPDATE submissions SET decision = ?, decision_rationale = ?, decided_by = ?, decided_at = ?,
            assigned_underwriter_id = COALESCE(assigned_underwriter_id, ?), status = 'decided', stage = 'done' WHERE id = ?`,
      args: [action, String(rationale).trim(), `${user.name} (${user.role})`, Date.now(), user.id, id],
    });

    await auditHuman(user, id, "decision.made", {
      action,
      rationale: String(rationale).trim(),
      accepted_recommendation: accepted_recommendation === true,
      override,
      ai_recommended_action: recAction,
    });

    return NextResponse.json({ ok: true, action, override, decided_by: user.name });
  } catch (e) {
    return errorResponse(e);
  }
}
