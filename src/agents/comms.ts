import { randomUUID } from "node:crypto";
import { db, initDb } from "@/db";
import { llmStructured, UNTRUSTED_DATA_RULE, sanitizeUntrusted } from "@/lib/llm";
import { draftEmailSchema } from "@/agents/schemas";

/**
 * Broker Communication Agent — drafts (never sends) a request for information.
 * The draft is persisted for assistant review/editing; "sending" is simulated
 * and audited, and requires a human action.
 */

export async function draftBrokerEmail(input: {
  brokerName: string;
  brokerEmail: string;
  businessName: string | null;
  ref: string;
  questions: string[];
  missingDocs: string[];
}): Promise<{ subject: string; body: string; questions: string[] }> {
  const prompt = [
    `Draft a concise, professional email to broker ${input.brokerName} <${input.brokerEmail}> requesting missing information for submission ${input.ref}${input.businessName ? ` (${input.businessName})` : ""}.`,
    "",
    "Open questions:",
    input.questions.map((q) => `- ${q}`).join("\n") || "- (none)",
    "",
    input.missingDocs.length ? `Missing documents: ${input.missingDocs.join(", ")}` : "",
    "",
    "Tone: friendly, specific, easy to action (bullet list). Under 200 words. Subject prefixed with the submission ref.",
  ].join("\n");
  const res = await llmStructured({ system: `You draft information-request emails for Tarnfield underwriting assistants. ${UNTRUSTED_DATA_RULE}`, prompt, schema: draftEmailSchema });
  return res.data;
}

export async function persistDraft(submissionId: string, draft: { subject: string; body: string; questions: string[] }, createdBy: string): Promise<string> {
  await initDb();
  const id = "draft_" + randomUUID().replace(/-/g, "").slice(0, 10);
  await db().execute({
    sql: "INSERT INTO broker_drafts (id, submission_id, subject, body, status, created_by, created_at) VALUES (?,?,?,?,?,?,?)",
    args: [id, submissionId, draft.subject, draft.body, "draft", createdBy, Date.now()],
  });
  for (const q of draft.questions) {
    await db().execute({
      sql: "INSERT INTO questions (id, submission_id, question, created_at) VALUES (?,?,?,?)",
      args: ["q_" + randomUUID().replace(/-/g, "").slice(0, 10), submissionId, q, Date.now()],
    });
  }
  return id;
}

export async function markInfoRequested(submissionId: string): Promise<void> {
  await db().execute({
    sql: "UPDATE submissions SET status = 'AWAITING_BROKER_RESPONSE', waitlisted_at = ? WHERE id = ?",
    args: [Date.now(), submissionId],
  });
}

export function sanitizeDraftContext(text: string): string {
  return sanitizeUntrusted(text);
}

