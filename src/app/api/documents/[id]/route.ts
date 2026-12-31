import { getDocumentContent } from "@/lib/ingest";
import { errorResponse, userFromToken, bearerFrom, verifyViewerTicket } from "@/lib/auth";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/documents/[id]?ticket=… — serve original bytes. Accepts a signed,
 *  10-minute viewer ticket (iframes cannot send Authorization headers) or a bearer token. */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const ticket = new URL(req.url).searchParams.get("ticket");
    let authorized = false;
    if (ticket && (await verifyViewerTicket(id, ticket))) authorized = true;
    else {
      const user = await userFromToken(bearerFrom(req));
      if (user) authorized = true;
    }
    if (!authorized) {
      return NextResponse.json({ error: "Authentication required", code: "UNAUTHORIZED" }, { status: 401 });
    }
    const doc = await getDocumentContent(id);
    if (!doc) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const disposition = new URL(req.url).searchParams.get("download") ? "attachment" : "inline";
    return new Response(new Uint8Array(doc.content), {
      headers: {
        "content-type": doc.mime,
        "content-disposition": `${disposition}; filename="${doc.filename.replace(/"/g, "")}"`,
      },
    });
  } catch (e) {
    return errorResponse(e);
  }
}
