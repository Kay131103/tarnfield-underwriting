import { randomUUID } from "node:crypto";
import { db, initDb } from "@/db";
import { requireUser, errorResponse } from "@/lib/auth";
import { auditHuman } from "@/lib/audit";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * PATCH /api/submissions/[id]/fields — human correction of extracted values.
 * { corrections: { [key]: value }, note? }
 * The original AI value is preserved in original_value_json for the audit trail.
 * Requires assistant/underwriter role (server-enforced).
 */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireUser(req, ["assistant", "underwriter"]);
    await initDb();
    const { id } = await ctx.params;
    const body = await req.json().catch(() => ({}));
    const corrections = body.corrections ?? {};
    const keys = Object.keys(corrections);
    if (!keys.length) return NextResponse.json({ error: "no corrections provided" }, { status: 400 });

    for (const key of keys) {
      const existing = await db().execute({
        sql: "SELECT * FROM extracted_fields WHERE submission_id = ? AND key = ?",
        args: [id, key],
      });
      const row = existing.rows[0] as any;
      const newValue = corrections[key] === null ? null : typeof corrections[key] === "object" ? JSON.stringify(corrections[key]) : String(corrections[key]);
      if (row) {
        await db().execute({
          sql: `UPDATE extracted_fields SET original_value_json = COALESCE(original_value_json, value_json),
                value_json = ?, status = 'extracted', updated_by = ?, updated_at = ? WHERE id = ?`,
          args: [newValue, user.id, Date.now(), row.id],
        });
      } else {
        await db().execute({
          sql: "INSERT INTO extracted_fields (id, submission_id, key, value_json, status, updated_by, updated_at) VALUES (?,?,?,?,?,?,?)",
          args: ["fld_" + randomUUID().replace(/-/g, "").slice(0, 12), id, key, newValue, "extracted", user.id, Date.now()],
        });
      }
    }
    await auditHuman(user, id, "fields.corrected", {
      keys,
      note: body.note ?? null,
      corrections: keys.reduce<Record<string, unknown>>((m, k) => {
        m[k] = typeof corrections[k] === "object" ? "[structured value]" : corrections[k];
        return m;
      }, {}),
    });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
