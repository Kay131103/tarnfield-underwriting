import { randomUUID } from "node:crypto";
import { db, initDb } from "@/db";
import { audit } from "@/lib/audit";

/**
 * Policy administration system integration adapter (simulated).
 *
 * Isolates the workspace from the (fictional) legacy policy system:
 *  - two sync types: validated draft submission sync, and authorized decision sync;
 *  - idempotent per (submission, type) — repeated calls update the same record;
 *  - payload validation before "transmission";
 *  - status tracking (pending / synced / failed) with retry counter;
 *  - simulated failure mode for the demo (first attempt fails when requested);
 *  - every attempt audited.
 * In production this adapter would be replaced by a REST/file-based client to
 * the real policy system (documented swap; no vendor is implied).
 */

export type SyncType = "submission_draft" | "decision";
export type SyncStatus = "pending" | "synced" | "failed";

export interface SyncResult {
  ok: boolean;
  external_ref: string;
  status: SyncStatus;
  attempts: number;
  error?: string;
}

export function validatePolicyPayload(payload: Record<string, unknown>): string | null {
  const p = payload as any;
  if (!p.external_ref) return "external_ref missing";
  if (!p.submission_ref) return "submission_ref missing";
  if (!p.insured?.name) return "insured business name missing";
  if (p.type === "decision" && !p.decision) return "decision missing";
  if (p.type === "decision" && !p.decided_by) return "decided_by missing (human decision required)";
  if (p.type === "submission_draft" && !p.coverage) return "coverage section missing";
  return null;
}

function buildExternalRef(submissionRef: string, type: SyncType): string {
  const num = submissionRef.replace("SUB-", "");
  return type === "decision" ? `PS-DEC-${num}` : `PS-DRAFT-${num}`;
}

export async function syncToPolicySystem(
  submissionId: string,
  submissionRef: string,
  type: SyncType,
  payload: Record<string, unknown>,
  opts: { actorId: string; actorName: string; simulateFailure?: boolean },
): Promise<SyncResult> {
  await initDb();
  const externalRef = buildExternalRef(submissionRef, type);
  const fullPayload = { ...payload, external_ref: externalRef, type, system: "Tarnfield Policy Manager (simulated)" };

  // payload validation BEFORE any transmission
  const validationError = validatePolicyPayload(fullPayload);
  if (validationError) {
    await audit(submissionId, "system", null, "Policy Adapter", "policy.sync_validation_failed", { externalRef, error: validationError });
    return { ok: false, external_ref: externalRef, status: "failed", attempts: 0, error: validationError };
  }

  // find existing record (idempotency)
  const existing = await db().execute({
    sql: "SELECT id, attempts FROM policy_records WHERE submission_id = ? AND sync_type = ?",
    args: [submissionId, type],
  });
  const prev = existing.rows[0] as any;
  const attempts = (prev?.attempts ?? 0) + 1;

  // simulated failure: only on the first attempt when requested (demo scenario 14)
  const fail = opts.simulateFailure === true && attempts === 1;
  const status: SyncStatus = fail ? "failed" : "synced";

  if (prev) {
    await db().execute({
      sql: "UPDATE policy_records SET payload_json = ?, status = ?, attempts = ?, last_error = ?, synced_by = ?, synced_at = ?, external_ref = ? WHERE id = ?",
      args: [JSON.stringify(fullPayload), status, attempts, fail ? "simulated transmission failure (policy system unavailable)" : null, opts.actorId, fail ? null : Date.now(), externalRef, prev.id],
    });
  } else {
    await db().execute({
      sql: "INSERT INTO policy_records (id, submission_id, sync_type, external_ref, payload_json, status, attempts, last_error, synced_by, synced_at) VALUES (?,?,?,?,?,?,?,?,?,?)",
      args: [
        "pol_" + randomUUID().replace(/-/g, "").slice(0, 10), submissionId, type, externalRef,
        JSON.stringify(fullPayload), status, attempts,
        fail ? "simulated transmission failure (policy system unavailable)" : null,
        opts.actorId, fail ? null : Date.now(),
      ],
    });
  }

  await audit(
    submissionId,
    "system",
    null,
    "Policy Adapter",
    fail ? "policy.sync_failed" : "policy.synced",
    { external_ref: externalRef, type, attempts, status, simulated_failure: fail || undefined, payload_ref: externalRef },
  );

  return fail
    ? { ok: false, external_ref: externalRef, status: "failed", attempts, error: "simulated transmission failure (policy system unavailable)" }
    : { ok: true, external_ref: externalRef, status: "synced", attempts };
}
