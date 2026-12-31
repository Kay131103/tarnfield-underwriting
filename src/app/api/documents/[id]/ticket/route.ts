import { requireUser, errorResponse, createViewerTicket } from "@/lib/auth";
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
