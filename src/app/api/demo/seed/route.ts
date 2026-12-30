import { requireUser, errorResponse } from "@/lib/auth";
import { SCENARIOS, buildScenarioAttachments } from "@/lib/synthetic/generator";
import { ingest } from "@/lib/ingest";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

/**
 * POST /api/demo/seed { scenario?: string }
 * Generates ONE synthetic submission (real PDFs/spreadsheets built in code) and
 * ingests it through the same inbox API path — no shortcuts. The UI then drives
 * processing step-by-step (each LLM stage is a separate request).
 */
export async function POST(req: Request) {
  try {
    await requireUser(req);
    const body = await req.json().catch(() => ({}));
    const key = body.scenario;
    const scenario = key ? SCENARIOS.find((s) => s.key === key) : SCENARIOS[Math.floor(Math.random() * SCENARIOS.length)];
    if (!scenario) return NextResponse.json({ error: `Unknown scenario: ${key}` }, { status: 400 });

    const { email, attachments } = await buildScenarioAttachments(scenario);
    const { id, ref, duplicateOf } = await ingest(email, attachments);
    return NextResponse.json({
      id,
      ref,
      scenario: scenario.key,
      title: scenario.title,
      duplicate_of: duplicateOf,
      note: "Ingested. Now call /process repeatedly to run the agent pipeline.",
    });
  } catch (e) {
    return errorResponse(e);
  }
}

