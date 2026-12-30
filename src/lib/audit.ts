import { db, initDb } from "@/db";
import type { UserRow } from "@/lib/auth";

/** Append-only audit trail. Every meaningful action flows through here. */

export type ActorType = "system" | "agent" | "human";

export async function audit(
  submissionId: string,
  actorType: ActorType,
  actorId: string | null,
  actorName: string,
  event: string,
  payload: Record<string, unknown> = {},
): Promise<void> {
  await initDb();
  await db().execute({
    sql: "INSERT INTO audit_events (submission_id, at, actor_type, actor_id, actor_name, event, payload_json) VALUES (?,?,?,?,?,?,?)",
    args: [submissionId, Date.now(), actorType, actorId, actorName, event, JSON.stringify(payload)],
  });
}

export function auditHuman(user: UserRow, submissionId: string, event: string, payload: Record<string, unknown> = {}) {
  return audit(submissionId, "human", user.id, `${user.name} (${user.role})`, event, payload);
}

