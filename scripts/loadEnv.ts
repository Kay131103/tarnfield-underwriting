import fs from "node:fs";

/** Loads .env (for tsx scripts; Next.js loads it automatically). */
export function loadEnv() {
  try {
    const text = fs.readFileSync(new URL("../.env", import.meta.url), "utf-8");
    for (const line of text.split("\n")) {
      const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
      if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
    }
  } catch {
    /* no .env */
  }
}
