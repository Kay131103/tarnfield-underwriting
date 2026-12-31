import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { db, initDb } from "@/db";

export type Role = "assistant" | "underwriter" | "compliance" | "admin";
export type Authority = "standard" | "senior" | "cuo";

export interface UserRow {
  id: string;
  email: string;
  name: string;
  role: Role;
  authority: Authority;
}

export function hashPassword(pw: string): string {
  const salt = randomBytes(16).toString("hex");
  return `${salt}:${scryptSync(pw, salt, 64).toString("hex")}`;
}

export function verifyPassword(pw: string, stored: string): boolean {
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  const candidate = scryptSync(pw, salt, 64);
  const expected = Buffer.from(hash, "hex");
  return candidate.length === expected.length && timingSafeEqual(candidate, expected);
}

/** Demo users (documented assumption; seeded automatically). */
export const DEMO_USERS = [
  { id: "u_assistant1", email: "assistant@tarnfield.com", passwordHash: hashPassword("tarnfield"), name: "Priya Nair", role: "assistant" as Role, authority: "standard" as Authority },
  { id: "u_underwriter1", email: "underwriter@tarnfield.com", passwordHash: hashPassword("tarnfield"), name: "Mark Ellison", role: "underwriter" as Role, authority: "standard" as Authority },
  { id: "u_senior1", email: "senior@tarnfield.com", passwordHash: hashPassword("tarnfield"), name: "Dana Whitfield", role: "underwriter" as Role, authority: "senior" as Authority },
  { id: "u_cuo", email: "cuo@tarnfield.com", passwordHash: hashPassword("tarnfield"), name: "Alan Tarnfield", role: "underwriter" as Role, authority: "cuo" as Authority },
  { id: "u_compliance", email: "compliance@tarnfield.com", passwordHash: hashPassword("tarnfield"), name: "Audit Bot", role: "compliance" as Role, authority: "standard" as Authority },
];

const SESSION_TTL_MS = 30 * 24 * 3600 * 1000;

/** Server-side secret for signing short-lived document-viewer tickets. */
async function authSecret(): Promise<string> {
  const res = await db().execute({ sql: "SELECT value FROM settings WHERE key = 'auth_secret'", args: [] });
  const existing = res.rows[0] as any;
  if (existing?.value) return existing.value;
  const secret = randomBytes(32).toString("hex");
  await db().execute({
    sql: "INSERT OR IGNORE INTO settings (key, value) VALUES ('auth_secret', ?)",
    args: [secret],
  });
  return secret;
}

const crypto_mod = await import("node:crypto");
/** Ticket format: `<exp>.<userId>.<sig>` where sig = HMAC(secret, `${docId}.${userId}.${exp}`). */
export async function createViewerTicket(docId: string, userId: string, ttlMs = 10 * 60 * 1000): Promise<string> {
  const secret = await authSecret();
  const exp = Date.now() + ttlMs;
  const sig = crypto_mod.createHmac("sha256", secret).update(`${docId}.${userId}.${exp}`).digest("hex");
  return `${exp}.${userId}.${sig}`;
}

export async function verifyViewerTicket(docId: string, ticket: string): Promise<boolean> {
  const parts = (ticket || "").split(".");
  if (parts.length !== 3) return false;
  const [expStr, userId, sig] = parts;
  const exp = Number(expStr);
  if (!exp || exp < Date.now() || !userId || !sig) return false;
  const secret = await authSecret();
  const expected = crypto_mod.createHmac("sha256", secret).update(`${docId}.${userId}.${exp}`).digest("hex");
  return sig.length === expected.length && timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
}

export async function createSession(userId: string): Promise<string> {
  await initDb();
  const token = randomBytes(32).toString("hex");
  await db().execute({
    sql: "INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?,?,?,?)",
    args: [token, userId, Date.now(), Date.now() + SESSION_TTL_MS],
  });
  return token;
}

export async function userFromToken(token: string | null | undefined): Promise<UserRow | null> {
  if (!token) return null;
  await initDb();
  const res = await db().execute({
    sql: "SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ? AND s.expires_at > ?",
    args: [token, Date.now()],
  });
  const row = res.rows[0] as any;
  if (!row) return null;
  // older DBs may not have the authority column
  let authority: Authority = "standard";
  try {
    authority = (row.authority as Authority) ?? "standard";
  } catch {
    /* column missing */
  }
  return { id: row.id, email: row.email, name: row.name, role: row.role, authority };
}

export function bearerFrom(req: Request): string | null {
  const auth = req.headers.get("authorization") || "";
  const m = /^Bearer\s+(.+)$/i.exec(auth);
  return m ? m[1].trim() : null;
}

export class HttpError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function requireUser(req: Request, roles?: Role[]): Promise<UserRow> {
  const user = await userFromToken(bearerFrom(req));
  if (!user) throw new HttpError(401, "UNAUTHORIZED", "Authentication required");
  if (roles && !roles.includes(user.role) && user.role !== "admin") {
    throw new HttpError(403, "FORBIDDEN", `Requires role: ${roles.join(" or ")}`);
  }
  return user;
}

export function errorResponse(e: unknown): Response {
  if (e instanceof HttpError) {
    return new Response(JSON.stringify({ error: e.message, code: e.code }), {
      status: e.status,
      headers: { "content-type": "application/json" },
    });
  }
  console.error("[api]", e);
  return new Response(JSON.stringify({ error: "Internal error" }), {
    status: 500,
    headers: { "content-type": "application/json" },
  });
}

