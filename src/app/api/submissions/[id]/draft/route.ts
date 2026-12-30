import { db, initDb } from "@/db";
import { requireUser, errorResponse } from "@/lib/auth";
import { auditHuman } from "@/lib/audit";
import { draftBrokerEmail, markInfoRequested } from "@/agents/comms";
import { loadExtracted } from "@/lib/orchestrator";
import { getSubmission } from "@/lib/ingest";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

/**
 * POST /api/submissions/[id]/draft — (re)generate the broker info-request draft.
 * PATCH — edit the draft (human).
 * PUT  — "send" the draft (simulated send, human action, audited).
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireUser(req, ["assistant", "underwriter"]);
    await initDb();
    const { id } = await ctx.params;
    const sub = await getSubmission(id);
    if (!sub) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const data = await loadExtracted(id);
    const findings = await db().execute({
      sql: "SELECT question FROM questions WHERE submission_id = ? AND answered = 0",
      args: [id],
    });
    const questions = findings.rows.map((r: any) => r.question);
    const missingDocs = (await db().execute({
      sql: "SELECT message FROM findings WHERE submission_id = ? AND type = 'missing' AND resolved = 0",
      args: [id],
    })).rows.map((r: any) => r.message);

    const draft = await draftBrokerEmail({
      brokerName: sub.broker_name,
      brokerEmail: sub.broker_email,
      businessName: data.business_name ?? null,
      ref: sub.ref,
      questions: questions.length ? questions : ["Please confirm the outstanding items on this submission."],
      missingDocs: missingDocs,
    });
    await db().execute({
      sql: "INSERT INTO broker_drafts (id, submission_id, subject, body, status, created_by, created_at) VALUES (?,?,?,?,?,?,?)",
      args: ["draft_" + Math.random().toString(36).slice(2, 10), id, draft.subject, draft.body, "draft", user.id, Date.now()],
    });
    return NextResponse.json({ ok: true, draft });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireUser(req, ["assistant", "underwriter"]);
    await initDb();
    const { id } = await ctx.params;
    const body = await req.json();
    if (!body.draft_id || typeof body.subject !== "string" || typeof body.body !== "string") {
      return NextResponse.json({ error: "draft_id, subject, body required" }, { status: 400 });
    }
    await db().execute({
      sql: "UPDATE broker_drafts SET subject = ?, body = ?, status = 'edited' WHERE id = ? AND submission_id = ?",
      args: [body.subject, body.body, body.draft_id, id],
    });
    await auditHuman(user, id, "draft.edited", { draft_id: body.draft_id });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function PUT(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireUser(req, ["assistant", "underwriter"]);
    await initDb();
    const { id } = await ctx.params;
    const body = await req.json();
    const draftId = body?.draft_id;
    if (!draftId) return NextResponse.json({ error: "draft_id required" }, { status: 400 });
    const draft = await db().execute({
      sql: "SELECT subject FROM broker_drafts WHERE id = ? AND submission_id = ?",
      args: [draftId, id],
    });
    if (!draft.rows[0]) return NextResponse.json({ error: "Draft not found" }, { status: 404 });
    await db().execute({
      sql: "UPDATE broker_drafts SET status = 'sent', sent_at = ? WHERE id = ?",
      args: [Date.now(), draftId],
    });
    await markInfoRequested(id);
    await auditHuman(user, id, "draft.sent", {
      draft_id: draftId,
      simulated: true,
      channel: "simulated email (broker inbox integration is a documented assumption)",
    });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
