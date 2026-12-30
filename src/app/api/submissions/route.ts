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
      conditions.push("stage = 'human_review' AND status = 'READY_FOR_UNDERWRITING'");
    }
    const filter = sp.get("filter");
    if (filter === "incomplete") conditions.push("(completeness = 'incomplete' OR status IN ('NEEDS_ASSISTANT_REVIEW','AWAITING_BROKER_APPROVAL'))");
    if (filter === "awaiting_broker") conditions.push("status = 'AWAITING_BROKER_RESPONSE'");
    if (filter === "ready_for_underwriting") conditions.push("status = 'READY_FOR_UNDERWRITING'");
    if (filter === "appetite_exception") conditions.push("recommended_action = 'refer'");
    if (filter === "senior_review") conditions.push("required_authority = 'senior' AND decided_by IS NULL");
    if (filter === "cuo_review") conditions.push("required_authority = 'cuo' AND decided_by IS NULL");
    if (filter === "approaching_start") {
      conditions.push(`policy_start_date IS NOT NULL AND policy_start_date != '' AND julianday(replace(policy_start_date,'T',' ')) - julianday('now') <= 10`);
    }
    if (filter === "sla_at_risk") {
      conditions.push("decided_by IS NULL AND ((julianday('now') - received_at/86400000.0) >= 0.4 OR policy_start_date IS NOT NULL AND julianday(replace(policy_start_date,'T',' ')) - julianday('now') <= 1)");
    }
    if (sp.get("q")) {
      conditions.push("(business_name LIKE ? OR broker_name LIKE ? OR ref LIKE ? OR email_subject LIKE ?)");
      const q = `%${sp.get("q")}%`;
      args.push(q, q, q, q);
    }
    let sql = "SELECT id, ref, received_at, broker_name, broker_email, business_name, status, stage, completeness, tiv_usd, value_verified, required_authority, policy_start_date, industry_class, assigned_underwriter_id, decision, recommended_action, decided_at, is_duplicate_of, process_started_at FROM submissions";    if (conditions.length) sql += " WHERE " + conditions.join(" AND ");
    const sort = sp.get("sort");
    sql += sort === "newest" ? " ORDER BY received_at DESC"
      : sort === "policy_start" ? " ORDER BY policy_start_date ASC, received_at ASC"
      : sort === "broker" ? " ORDER BY broker_name COLLATE NOCASE ASC, received_at ASC"
      : " ORDER BY received_at ASC"; // client default: oldest first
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

