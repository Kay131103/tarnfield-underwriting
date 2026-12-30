import { ingest, type IncomingAttachment } from "@/lib/ingest";
import { requireUser, errorResponse } from "@/lib/auth";
import { processAll } from "@/lib/orchestrator";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

/**
 * Simulated email inbox. A real integration would be an IMAP/Graph listener;
 * here the mailbox is exposed as an API (documented in README).
 * Body: { email: {broker_name, broker_email, broker_phone?, subject, body},
 *         attachments: [{filename, mime, data_base64}], process?: boolean }
 */
export async function POST(req: Request) {
  try {
    await requireUser(req); // any authenticated user can simulate an incoming email
    const body = await req.json().catch(() => null);
    if (!body?.email || !Array.isArray(body?.attachments)) {
      return NextResponse.json({ error: "email and attachments required" }, { status: 400 });
    }
    const attachments: IncomingAttachment[] = body.attachments.map((a: any) => ({
      filename: a.filename,
      mime: a.mime || "application/octet-stream",
      data: Buffer.from(a.data_base64, "base64"),
    }));
    const { id, ref, duplicateOf } = await ingest(body.email, attachments);
    let processResult = null;
    if (body.process) {
      processResult = await processAll(id);
    }
    return NextResponse.json({ id, ref, duplicate_of: duplicateOf, process: processResult });
  } catch (e) {
    return errorResponse(e);
  }
}

