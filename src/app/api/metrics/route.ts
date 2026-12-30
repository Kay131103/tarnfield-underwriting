import { db, initDb } from "@/db";
import { requireUser, errorResponse } from "@/lib/auth";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/metrics — operations dashboard (synthetic demo data; labeled as such). */
export async function GET(req: Request) {
  try {
    await requireUser(req);
    await initDb();
    const subs = (await db().execute("SELECT * FROM submissions")).rows as any[];
    const runs = (await db().execute("SELECT * FROM agent_runs")).rows as any[];
    const fields = (await db().execute("SELECT * FROM extracted_fields WHERE original_value_json IS NOT NULL")).rows as any[];
    const recs = (await db().execute("SELECT submission_id, action FROM recommendations r WHERE created_at = (SELECT MAX(created_at) FROM recommendations WHERE submission_id = r.submission_id)")).rows as any[];
    const decided = subs.filter((s) => s.decided_by);
    const overrides = decided.filter((s) => {
      const rec = recs.find((r) => r.submission_id === s.id);
      return rec && rec.action !== s.decision;
    });
    const durations = subs
      .filter((s) => s.decided_at && s.received_at)
      .map((s) => (s.decided_at - s.received_at) / 3600_000);
    const firstResponse = subs
      .filter((s) => s.process_finished_at && s.received_at)
      .map((s) => (s.process_finished_at - s.received_at) / 1000);
    return NextResponse.json({
      label: "Synthetic demonstration data — not production metrics",
      submission_volume: subs.length,
      by_status: subs.reduce<Record<string, number>>((m, s) => ((m[s.status] = (m[s.status] ?? 0) + 1), m), {}),
      pending_review: subs.filter((s) => s.stage === "human_review" && s.status === "ready" && !s.decided_by).length,
      incomplete: subs.filter((s) => s.completeness === "incomplete").length,
      decided: decided.length,
      decision_mix: decided.reduce<Record<string, number>>((m, s) => ((m[s.decision] = (m[s.decision] ?? 0) + 1), m), {}),
      recommendation_override_rate: decided.length ? overrides.length / decided.length : 0,
      human_correction_events: fields.length,
      agent_runs: runs.length,
      agent_failure_rate: runs.length ? runs.filter((r) => r.status === "error").length / runs.length : 0,
      avg_agent_seconds: runs.length
        ? runs.filter((r) => r.finished_at).reduce((s, r) => s + (r.finished_at - r.started_at), 0) / runs.filter((r) => r.finished_at).length / 1000
        : 0,
      avg_first_response_seconds: firstResponse.length ? firstResponse.reduce((a, b) => a + b, 0) / firstResponse.length : 0,
      avg_decision_hours: durations.length ? durations.reduce((a, b) => a + b, 0) / durations.length : 0,
    });
  } catch (e) {
    return errorResponse(e);
  }
}

