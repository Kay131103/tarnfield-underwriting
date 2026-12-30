import { randomUUID } from "node:crypto";
import { db, initDb } from "@/db";
import { requireUser, errorResponse } from "@/lib/auth";
import { auditHuman } from "@/lib/audit";
import { sanitizeUntrusted } from "@/lib/llm";
import { sha256 } from "@/lib/ingest";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/submissions/[id]/broker-reply — simulated broker reply.
 * Stores the reply text and any new documents, preserves historical drafts,
 * and puts the submission into REPROCESSING (extraction re-runs with the new
 * context; findings are recomputed). No agent decides anything here.
 * Body: { body: string, attachments?: [{ filename, mime, data_base64 }] }
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireUser(req, ["assistant", "underwriter"]);
    await initDb();
    const { id } = await ctx.params;
    const body = await req.json().catch(() => ({}));
    if (!body.body && !body.attachments?.length) {
      return NextResponse.json({ error: "reply body or attachments required" }, { status: 400 });
    }
    const sub = await db().execute({ sql: "SELECT status FROM submissions WHERE id = ?", args: [id] });
    if (!sub.rows[0]) return NextResponse.json({ error: "Not found" }, { status: 404 });

    if (body.body) {
      await db().execute({
        sql: "INSERT INTO documents (id, submission_id, kind, filename, mime, size, sha256, content, uploaded_at) VALUES (?,?,?,?,?,?,?,?,?)",
        args: [
          "doc_" + randomUUID().replace(/-/g, "").slice(0, 12), id, "reply",
          "broker-reply.txt", "text/plain", Buffer.byteLength(body.body),
          sha256(Buffer.from(body.body)), sanitizeUntrusted(body.body), Date.now(),
        ],
      });
    }
    for (const att of body.attachments ?? []) {
      const data = Buffer.from(att.data_base64, "base64");
      await db().execute({
        sql: "INSERT INTO documents (id, submission_id, kind, filename, mime, size, sha256, content, uploaded_at) VALUES (?,?,?,?,?,?,?,?,?)",
        args: [
          "doc_" + randomUUID().replace(/-/g, "").slice(0, 12), id, att.kind || "other",
          att.filename, att.mime || "application/octet-stream", data.length, sha256(data), data, Date.now(),
        ],
      });
    }

    await db().execute({
      sql: "UPDATE submissions SET status = 'REPROCESSING', stage = 'intake' WHERE id = ?",
      args: [id],
    });
    await auditHuman(user, id, "broker_reply.received", {
      simulated: true,
      has_body: !!body.body,
      attachments: (body.attachments ?? []).map((a: any) => a.filename),
      note: "submission queued for reprocessing; historical drafts and audit preserved",
    });
    return NextResponse.json({ ok: true, status: "REPROCESSING" });
  } catch (e) {
    return errorResponse(e);
  }
}
