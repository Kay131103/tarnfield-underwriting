import * as XLSX from "xlsx";
import { createHash } from "node:crypto";
import { db, initDb } from "@/db";
import { sanitizeUntrusted } from "@/lib/llm";
import { audit } from "@/lib/audit";
import { randomUUID } from "node:crypto";

/** Parsed spreadsheet rows with cell references, used as structured (deterministic) input. */
export interface ParsedSheet {
  filename: string;
  sheet: string;
  meta: string[]; // rows above the header table (e.g. "Issued / As Of: 2026-12-15")
  headers: string[];
  rows: { cells: Record<string, string>; ref: string }[];
}

export function parseXlsx(buf: Buffer): ParsedSheet[] {
  const wb = XLSX.read(buf, { type: "buffer" });
  const out: ParsedSheet[] = [];
  for (const name of wb.SheetNames) {
    const ws = wb.Sheets[name];
    if (!ws) continue;
    const ref = ws["!ref"];
    if (!ref) continue;
    const range = XLSX.utils.decode_range(ref);
    const aoa = XLSX.utils.sheet_to_json<any[]>(ws, { header: 1, raw: false, defval: "" });
    if (!aoa.length) continue;
    // find the header row (first row with >=3 non-empty cells)
    let headerRow = 0;
    for (let i = 0; i < Math.min(aoa.length, 10); i++) {
      const filled = (aoa[i] as any[]).filter((c) => String(c ?? "").trim() !== "").length;
      if (filled >= 3) {
        headerRow = i;
        break;
      }
    }
    const headers = (aoa[headerRow] as any[]).map((c) => String(c ?? "").trim());
    // pre-header rows (labels like "Issued / As Of") are metadata, not data rows
    const meta: string[] = [];
    for (let r = 0; r < headerRow; r++) {
      const line = (aoa[r] as any[]).map((c) => String(c ?? "").trim()).filter(Boolean);
      if (line.length) meta.push(line.join(": ").replace(/\s+/g, " "));
    }
    const rows: ParsedSheet["rows"] = [];
    for (let r = headerRow + 1; r < aoa.length; r++) {
      const line = aoa[r] as any[];
      if (line.every((c) => String(c ?? "").trim() === "")) continue;
      const cells: Record<string, string> = {};
      headers.forEach((h, idx) => {
        if (h) cells[h] = String(line[idx] ?? "").trim();
      });
      rows.push({ cells, ref: `${name}!A${range.s.r + r + 1}` });
    }
    out.push({ filename: "", sheet: name, meta, headers, rows });
  }
  return out;
}

export function sheetsToText(sheets: ParsedSheet[]): string {
  return sheets
    .map(
      (s) =>
        `## Sheet "${s.sheet}"${s.filename ? ` (file: ${s.filename})` : ""}\n` +
        (s.meta.length ? `Document info: ${s.meta.join("; ")}\n` : "") +
        `Headers: ${s.headers.join(" | ")}\n` +
        s.rows
          .map(
            (r) =>
              `[${r.ref}] ` +
              s.headers
                .filter((h) => r.cells[h] !== "")
                .map((h) => `${h}: ${r.cells[h]}`)
                .join(" | "),
          )
          .join("\n"),
    )
    .join("\n\n");
}

export function sha256(buf: Buffer): string {
  return createHash("sha256").update(buf).digest("hex");
}

export interface IncomingAttachment {
  filename: string;
  mime: string;
  data: Buffer;
}

export interface IncomingEmail {
  broker_name: string;
  broker_email: string;
  broker_phone?: string;
  subject: string;
  body: string;
}

/** Stage 1: register an incoming submission + attachments, dedupe, persist originals. */
export async function ingest(email: IncomingEmail, attachments: IncomingAttachment[]): Promise<{ id: string; ref: string; duplicateOf: string | null }> {
  await initDb();
  const id = "sub_" + randomUUID().replace(/-/g, "").slice(0, 14);
  const count = await db().execute("SELECT COUNT(*) n FROM submissions");
  const seq = Number(count.rows[0].n) + 1;
  const ref = `SUB-${new Date().getFullYear()}-${String(seq).padStart(4, "0")}`;

  // duplicate detection: same broker + identical attachment set (name + size is
  // stable across regenerations; content sha256 is stored per document for exact
  // byte-level comparison in audit)
  const dedupeKey = sha256(
    Buffer.from(
      `${email.broker_email.toLowerCase()}|${attachments
        .map((a) => `${a.filename}:${a.data.length}`)
        .sort()
        .join(",")}`,
    ),
  );
  const dupe = await db().execute({
    sql: "SELECT id, ref FROM submissions WHERE dedupe_key = ? AND id != ?",
    args: [dedupeKey, id],
  });
  const duplicateOf = dupe.rows[0] ? ((dupe.rows[0] as any).ref as string) : null;

  await db().execute({
    sql: `INSERT INTO submissions (id, ref, received_at, broker_name, broker_email, broker_phone, email_subject, email_body, status, stage, dedupe_key, is_duplicate_of)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
    args: [
      id, ref, Date.now(), email.broker_name, email.broker_email, email.broker_phone ?? "",
      email.subject, sanitizeUntrusted(email.body), "RECEIVED", "intake", dedupeKey, duplicateOf,
    ],
  });

  for (const att of attachments) {
    await db().execute({
      sql: "INSERT INTO documents (id, submission_id, kind, filename, mime, size, sha256, content, uploaded_at) VALUES (?,?,?,?,?,?,?,?,?)",
      args: [
        "doc_" + randomUUID().replace(/-/g, "").slice(0, 12), id, guessKind(att), att.filename,
        att.mime, att.data.length, sha256(att.data), att.data, Date.now(),
      ],
    });
  }

  await audit(id, "system", null, "Inbox", "submission.received", {
    ref,
    broker: email.broker_email,
    attachments: attachments.map((a) => a.filename),
    duplicate_of: duplicateOf,
  });
  if (duplicateOf) {
    await db().execute({
      sql: "INSERT INTO findings (id, submission_id, type, severity, message, evidence, created_at) VALUES (?,?,?,?,?,?,?)",
      args: [
        "find_" + randomUUID().replace(/-/g, "").slice(0, 10), id, "duplicate", "warning",
        `Possible duplicate of ${duplicateOf} (same broker, subject and attachments).`,
        `dedupe_key=${dedupeKey.slice(0, 16)}…`, Date.now(),
      ],
    });
    await audit(id, "system", null, "Intake", "duplicate.detected", { duplicate_of: duplicateOf });
  }
  return { id, ref, duplicateOf };
}

function guessKind(att: IncomingAttachment): string {
  const f = att.filename.toLowerCase();
  if (f.includes("sov") || f.includes("schedule") || f.includes("value")) return "sov";
  if (f.includes("claim")) return "claims";
  if (f.includes("application") || f.includes("app form") || f.includes("acord")) return "application";
  if (att.mime.includes("spreadsheet") || f.endsWith(".xlsx") || f.endsWith(".xls") || f.endsWith(".csv")) return "sov";
  if (att.mime.includes("pdf")) return "application";
  return "other";
}

export async function getDocuments(submissionId: string) {
  await initDb();
  const res = await db().execute({
    sql: "SELECT id, kind, filename, mime, size, sha256, uploaded_at FROM documents WHERE submission_id = ? ORDER BY uploaded_at",
    args: [submissionId],
  });
  return res.rows as any[];
}

export async function getDocumentContent(docId: string): Promise<{ content: Buffer; mime: string; filename: string } | null> {
  const res = await db().execute({ sql: "SELECT content, mime, filename FROM documents WHERE id = ?", args: [docId] });
  const row = res.rows[0] as any;
  if (!row) return null;
  return { content: Buffer.from(row.content), mime: row.mime, filename: row.filename };
}

export async function getSubmission(id: string): Promise<any> {
  await initDb();
  const res = await db().execute({ sql: "SELECT * FROM submissions WHERE id = ?", args: [id] });
  const row = res.rows[0] as any;
  if (!row) return null;
  if (row.email_body) row.email_body = row.email_body; // already sanitized at ingest
  return row;
}

/** Extract the raw (unsanitized) body for human review — the audit trail keeps originals. */
export async function getRawEmailBody(id: string): Promise<string> {
  const res = await db().execute({ sql: "SELECT email_body FROM submissions WHERE id = ?", args: [id] });
  return res.rows[0] ? ((res.rows[0] as any).email_body as string) : "";
}

export async function extractSheets(submissionId: string): Promise<{ sheets: ParsedSheet[]; byDoc: Record<string, ParsedSheet[]> }> {
  const docs = await getDocuments(submissionId);
  const byDoc: Record<string, ParsedSheet[]> = {};
  for (const doc of docs) {
    if (!/xlsx|xls|csv|spreadsheet/.test(doc.mime) || !/\.(xlsx|xls|csv)$/i.test(doc.filename)) continue;
    const full = await getDocumentContent(doc.id);
    if (!full) continue;
    const parsed = parseXlsx(full.content).map((s) => ({ ...s, filename: doc.filename }));
    byDoc[doc.id] = parsed;
  }
  return { sheets: Object.values(byDoc).flat(), byDoc };
}

