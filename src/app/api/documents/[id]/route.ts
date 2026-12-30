import { getDocumentContent } from "@/lib/ingest";
import { requireUser, errorResponse } from "@/lib/auth";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/documents/[id] — serve the original document bytes (viewer + audit). */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    await requireUser(req);
    const { id } = await ctx.params;
    const doc = await getDocumentContent(id);
    if (!doc) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const ext = doc.filename.toLowerCase().endsWith(".pdf") ? "pdf" : "bin";
    const disposition = new URL(req.url).searchParams.get("download") ? "attachment" : "inline";
    return new Response(new Uint8Array(doc.content), {
      headers: {
        "content-type": doc.mime,
        "content-disposition": `${disposition}; filename="${doc.filename.replace(/"/g, "")}"`,
        ...(ext === "pdf" ? {} : {}),
      },
    });
  } catch (e) {
    return errorResponse(e);
  }
}
