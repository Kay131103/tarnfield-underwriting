import { requireUser, errorResponse } from "@/lib/auth";
import { processStep, processAll } from "@/lib/orchestrator";
import { audit } from "@/lib/audit";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

/**
 * POST /api/submissions/[id]/process — run one pipeline step (or ?all=1).
 * This only PREPARES the submission; it can never set a decision.
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireUser(req);
    const { id } = await ctx.params;
    const all = new URL(req.url).searchParams.get("all") === "1";
    const result = all ? await processAll(id) : await processStep(id);
    await audit(id, "human", user.id, `${user.name} (${user.role})`, "pipeline.step_triggered", {
      result,
      all,
    });
    return NextResponse.json(result);
  } catch (e) {
    return errorResponse(e);
  }
}
