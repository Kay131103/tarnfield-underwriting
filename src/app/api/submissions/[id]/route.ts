import { db, initDb } from "@/db";
import { requireUser, errorResponse } from "@/lib/auth";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/submissions/[id] — full workspace payload */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    await requireUser(req);
    await initDb();
    const { id } = await ctx.params;
    const sub = await db().execute({ sql: "SELECT * FROM submissions WHERE id = ?", args: [id] });
    if (!sub.rows[0]) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const [docs, fields, findings, assessments, recs, runs, drafts, questions, audits, policy] = await Promise.all([
      db().execute({ sql: "SELECT id, kind, filename, mime, size, sha256, uploaded_at FROM documents WHERE submission_id = ? ORDER BY uploaded_at", args: [id] }),
      db().execute({ sql: "SELECT * FROM extracted_fields WHERE submission_id = ? ORDER BY key", args: [id] }),
      db().execute({ sql: "SELECT * FROM findings WHERE submission_id = ? ORDER BY created_at", args: [id] }),
      db().execute({ sql: "SELECT * FROM appetite_assessments WHERE submission_id = ?", args: [id] }),
      db().execute({ sql: "SELECT * FROM recommendations WHERE submission_id = ? ORDER BY created_at DESC LIMIT 1", args: [id] }),
      db().execute({ sql: "SELECT id, agent, status, attempt, model, output_summary, error, started_at, finished_at FROM agent_runs WHERE submission_id = ? ORDER BY started_at", args: [id] }),
      db().execute({ sql: "SELECT * FROM broker_drafts WHERE submission_id = ? ORDER BY created_at DESC", args: [id] }),
      db().execute({ sql: "SELECT * FROM questions WHERE submission_id = ? ORDER BY created_at", args: [id] }),
      db().execute({ sql: "SELECT seq, at, actor_type, actor_name, event, payload_json FROM audit_events WHERE submission_id = ? ORDER BY seq", args: [id] }),
      db().execute({ sql: "SELECT * FROM policy_records WHERE submission_id = ?", args: [id] }),
    ]);
    return NextResponse.json({
      submission: sub.rows[0],
      documents: docs.rows,
      fields: fields.rows,
      findings: findings.rows,
      assessments: assessments.rows,
      recommendation: recs.rows[0] ?? null,
      agent_runs: runs.rows,
      drafts: drafts.rows,
      questions: questions.rows,
      audit: audits.rows,
      policy_record: policy.rows[0] ?? null,
    });
  } catch (e) {
    return errorResponse(e);
  }
}
