import { db, initDb } from "@/db";
import { requireUser, errorResponse } from "@/lib/auth";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/submissions — dashboard list with filters */
export async function GET(req: Request) {
  try {
    await requireUser(req);
    await initDb();
    const sp = new URL(req.url).searchParams;
    const conditions: string[] = [];
    const args: any[] = [];
    const eq = (col: string, param: string) => {
      const v = sp.get(param);
      if (v) {
        conditions.push(`${col} = ?`);
        args.push(v);
      }
    };
    eq("status", "status");
    eq("broker_email", "broker");
    if (sp.get("decision_ready") === "true") {
      conditions.push("stage = 'human_review' AND status = 'ready'");
    }
    if (sp.get("attention") === "true") {
      conditions.push("(status IN ('needs_info','error') OR (stage = 'human_review' AND status = 'ready' AND decided_by IS NULL))");
    }
    if (sp.get("q")) {
      conditions.push("(business_name LIKE ? OR broker_name LIKE ? OR ref LIKE ? OR email_subject LIKE ?)");
      const q = `%${sp.get("q")}%`;
      args.push(q, q, q, q);
    }
    let sql = "SELECT id, ref, received_at, broker_name, broker_email, business_name, status, stage, completeness, tiv_usd, industry_class, assigned_underwriter_id, decision, recommended_action, decided_at, is_duplicate_of, process_started_at FROM submissions";
    if (conditions.length) sql += " WHERE " + conditions.join(" AND ");
    sql += " ORDER BY received_at DESC";
    const res = await db().execute({ sql, args });
    const rows = res.rows as any[];
    // time awaiting action
    for (const r of rows) {
      const anchor = r.decided_at ?? r.process_finished_at ?? r.process_started_at ?? r.received_at;
      r.waiting_hours = Math.max(0, (Date.now() - Number(anchor)) / 3600_000);
    }
    return NextResponse.json({ submissions: rows });
  } catch (e) {
    return errorResponse(e);
  }
}

