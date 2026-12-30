import { db, initDb } from "@/db";
import { requireUser, errorResponse } from "@/lib/auth";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/audit?submission_id=… or ?q=… — compliance access to audit trails.
 * Available to compliance/admin roles (and underwriters read-only via UI).
 */
export async function GET(req: Request) {
  try {
    const user = await requireUser(req, ["compliance", "underwriter", "assistant"]);
    await initDb();
    const sp = new URL(req.url).searchParams;
    const submissionId = sp.get("submission_id");
    const q = sp.get("q");
    let sql = "SELECT seq, submission_id, at, actor_type, actor_name, event, payload_json FROM audit_events";
    const conditions: string[] = [];
    const args: any[] = [];
    if (submissionId) {
      conditions.push("submission_id = ?");
      args.push(submissionId);
    }
    if (q) {
      conditions.push("(event LIKE ? OR payload_json LIKE ? OR submission_id = ?)");
      args.push(`%${q}%`, `%${q}%`, q);
    }
    if (conditions.length) sql += " WHERE " + conditions.join(" AND ");
    sql += " ORDER BY seq DESC LIMIT " + (Number(sp.get("limit")) || 500);
    const res = await db().execute({ sql, args });
    return NextResponse.json({ events: res.rows, viewer: user.role });
  } catch (e) {
    return errorResponse(e);
  }
}

