import { createClient, type Client } from "@libsql/client";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { APPETITE_RULES_V2 } from "@/lib/appetite/rules";
import { DEMO_USERS } from "@/lib/auth";

/**
 * Database layer. SQLite (libsql) locally via file:, hosted Turso in prod via env.
 * All persistence flows through this module.
 */

let client: Client | null = null;

export function db(): Client {
  if (client) return client;
  const url = process.env.TURSO_DATABASE_URL || localFileUrl();
  client = createClient({
    url,
    authToken: process.env.TURSO_AUTH_TOKEN || undefined,
  });
  return client;
}

function localFileUrl(): string {
  const dir = path.join(process.cwd(), "data");
  mkdirSync(dir, { recursive: true });
  return "file:" + path.join(dir, "tarnfield.db");
}

let ready: Promise<void> | null = null;

export function initDb(): Promise<void> {
  if (!ready) {
    ready = doInit().catch((e) => {
      ready = null;
      throw e;
    });
  }
  return ready;
}

async function doInit() {
  const d = db();
  const stmts = [
    `CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      name TEXT NOT NULL,
      role TEXT NOT NULL, -- assistant | underwriter | compliance | admin
      authority TEXT NOT NULL DEFAULT 'standard', -- standard | senior | cuo
      created_at INTEGER NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id),
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS submissions (
      id TEXT PRIMARY KEY,
      ref TEXT UNIQUE NOT NULL,          -- human-readable, e.g. SUB-2027-0001
      received_at INTEGER NOT NULL,
      broker_name TEXT DEFAULT '',
      broker_email TEXT DEFAULT '',
      broker_phone TEXT DEFAULT '',
      email_subject TEXT DEFAULT '',
      email_body TEXT NOT NULL,
      business_name TEXT DEFAULT '',
      status TEXT NOT NULL,              -- workflow state machine (lib/state.ts)
      stage TEXT NOT NULL,               -- pipeline pointer: intake|extraction|validation|appetite|recommendation|human_review|done
      completeness TEXT DEFAULT 'unknown',
      tiv_usd REAL,
      computed_tiv_cents INTEGER,
      value_verified INTEGER,
      required_authority TEXT,           -- standard | senior | cuo (deterministic)
      policy_start_date TEXT,
      assigned_underwriter_id TEXT,
      decision TEXT,                     -- quote | decline | refer
      decision_rationale TEXT,
      decision_snapshot TEXT,
      decided_by TEXT,
      decided_at INTEGER,
      recommended_action TEXT,
      industry_class TEXT DEFAULT '',
      is_duplicate_of TEXT,
      dedupe_key TEXT,
      waitlisted_at INTEGER,
      policy_synced_at INTEGER,
      process_started_at INTEGER,
      process_finished_at INTEGER
    )`,
    `CREATE INDEX IF NOT EXISTS idx_sub_status ON submissions(status, received_at)`,
    `CREATE TABLE IF NOT EXISTS documents (
      id TEXT PRIMARY KEY,
      submission_id TEXT NOT NULL REFERENCES submissions(id),
      kind TEXT NOT NULL,                -- email | application | sov | claims | other
      filename TEXT NOT NULL,
      mime TEXT NOT NULL,
      size INTEGER NOT NULL,
      sha256 TEXT NOT NULL,
      content BLOB NOT NULL,             -- original bytes preserved
      uploaded_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_docs_sub ON documents(submission_id)`,
    `CREATE TABLE IF NOT EXISTS extracted_fields (
      id TEXT PRIMARY KEY,
      submission_id TEXT NOT NULL REFERENCES submissions(id),
      key TEXT NOT NULL,
      value_json TEXT,
      status TEXT NOT NULL DEFAULT 'extracted', -- extracted | missing | uncertain | conflicting
      confidence REAL,
      source_doc_id TEXT,
      source_ref TEXT,                   -- e.g. "application.pdf p.1 §Insured" / "SOV.xlsx!Locations!C4"
      evidence TEXT,
      original_value_json TEXT,          -- value before human correction
      updated_by TEXT,
      updated_at INTEGER NOT NULL,
      UNIQUE(submission_id, key)
    )`,
    `CREATE TABLE IF NOT EXISTS findings (
      id TEXT PRIMARY KEY,
      submission_id TEXT NOT NULL REFERENCES submissions(id),
      type TEXT NOT NULL,                -- missing | conflict | calculation | duplicate | ambiguity | manual_verify
      severity TEXT NOT NULL,            -- blocker | warning | info
      message TEXT NOT NULL,
      evidence TEXT,
      resolved INTEGER NOT NULL DEFAULT 0,
      resolved_by TEXT,
      resolved_at INTEGER,
      created_at INTEGER NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS appetite_rules (
      id TEXT PRIMARY KEY,
      version INTEGER NOT NULL,
      code TEXT NOT NULL,
      title TEXT NOT NULL,
      kind TEXT NOT NULL,                -- industry | limit | geo | claims | authority | escalation
      params_json TEXT NOT NULL,
      description TEXT NOT NULL,
      UNIQUE(version, code)
    )`,
    `CREATE TABLE IF NOT EXISTS appetite_assessments (
      id TEXT PRIMARY KEY,
      submission_id TEXT NOT NULL REFERENCES submissions(id),
      rule_code TEXT NOT NULL,
      rule_version INTEGER NOT NULL,
      rule_title TEXT NOT NULL,
      result TEXT NOT NULL,              -- within | outside | higher_authority | cannot_assess | na
      evidence TEXT NOT NULL,
      explanation TEXT NOT NULL,
      created_at INTEGER NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS recommendations (
      id TEXT PRIMARY KEY,
      submission_id TEXT NOT NULL REFERENCES submissions(id),
      action TEXT NOT NULL,              -- quote | decline | refer | need_info
      summary TEXT NOT NULL,
      rationale TEXT NOT NULL,
      risk_factors TEXT,                 -- JSON array
      uncertainties TEXT,                -- JSON array
      agent_run_id TEXT,
      created_at INTEGER NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS agent_runs (
      id TEXT PRIMARY KEY,
      submission_id TEXT NOT NULL,
      agent TEXT NOT NULL,               -- extraction | validation | appetite | recommendation | comms
      status TEXT NOT NULL,              -- running | done | error | skipped
      attempt INTEGER NOT NULL DEFAULT 1,
      model TEXT,
      input_summary TEXT,
      output_summary TEXT,
      tokens_json TEXT,
      error TEXT,
      started_at INTEGER NOT NULL,
      finished_at INTEGER
    )`,
    `CREATE INDEX IF NOT EXISTS idx_runs_sub ON agent_runs(submission_id, started_at)`,
    `CREATE TABLE IF NOT EXISTS questions (
      id TEXT PRIMARY KEY,
      submission_id TEXT NOT NULL,
      question TEXT NOT NULL,
      answered INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS broker_drafts (
      id TEXT PRIMARY KEY,
      submission_id TEXT NOT NULL,
      subject TEXT NOT NULL,
      body TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'draft', -- draft | edited | sent
      created_by TEXT,
      created_at INTEGER NOT NULL,
      sent_at INTEGER
    )`,
    `CREATE TABLE IF NOT EXISTS policy_records (
      id TEXT PRIMARY KEY,
      submission_id TEXT NOT NULL,
      sync_type TEXT NOT NULL DEFAULT 'decision',
      external_ref TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      attempts INTEGER NOT NULL DEFAULT 1,
      last_error TEXT,
      synced_by TEXT NOT NULL,
      synced_at INTEGER NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS audit_events (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      submission_id TEXT NOT NULL,
      at INTEGER NOT NULL,
      actor_type TEXT NOT NULL,          -- system | agent | human
      actor_id TEXT,
      actor_name TEXT,
      event TEXT NOT NULL,
      payload_json TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_audit_sub ON audit_events(submission_id, seq)`,
    `CREATE TABLE IF NOT EXISTS processed_files (
      sha256 TEXT PRIMARY KEY,
      submission_id TEXT NOT NULL,
      extraction_json TEXT NOT NULL,
      created_at INTEGER NOT NULL
    )`,
  ];
  for (const sql of stmts) await d.execute(sql);

  // lightweight migrations for databases created before v2 of the schema
  for (const col of [
    "authority TEXT NOT NULL DEFAULT 'standard'",
    "computed_tiv_cents INTEGER",
    "value_verified INTEGER",
    "required_authority TEXT",
    "decision_snapshot TEXT",
    "policy_start_date TEXT",
  ]) {
    const table = col.startsWith("authority") ? "users" : "submissions";
    try {
      await d.execute(`ALTER TABLE ${table} ADD COLUMN ${col}`);
    } catch {
      /* column already exists */
    }
  }

  await seedUsers(d);
  await seedRules(d);
}

async function seedUsers(d: Client) {
  const existing = await d.execute("SELECT COUNT(*) n FROM users");
  if (Number(existing.rows[0].n) > 0) return;
  for (const u of DEMO_USERS) {
    await d.execute({
      sql: "INSERT OR IGNORE INTO users (id, email, password_hash, name, role, authority, created_at) VALUES (?,?,?,?,?,?,?)",
      args: [u.id, u.email, u.passwordHash, u.name, u.role, u.authority, Date.now()],
    });
  }
}

async function seedRules(d: Client) {
  const existing = await d.execute("SELECT COUNT(*) n FROM appetite_rules WHERE version = 2");
  if (Number(existing.rows[0].n) > 0) return;
  await d.execute("DELETE FROM appetite_rules WHERE version != 2");
  for (const r of APPETITE_RULES_V2) {
    await d.execute({
      sql: "INSERT OR IGNORE INTO appetite_rules VALUES (?,?,?,?,?,?,?)",
      args: [`${r.version}:${r.code}`, r.version, r.code, r.title, r.kind, JSON.stringify(r.params), r.description],
    });
  }
}

