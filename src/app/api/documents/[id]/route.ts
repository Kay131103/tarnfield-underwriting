import { getDocumentContent } from "@/lib/ingest";
import { requireUser, errorResponse, userFromToken, bearerFrom, createViewerTicket, verifyViewerTicket } from "@/lib/auth";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** POST /api/documents/[id]/ticket — mint a short-lived viewer URL for iframes. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireUser(req);
    const { id } = await ctx.params;
    const ticket = await createViewerTicket(id, user.id);
    return NextResponse.json({ url: `/api/documents/${id}?ticket=${ticket}` });
  } catch (e) {
    return errorResponse(e);
  }
}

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
