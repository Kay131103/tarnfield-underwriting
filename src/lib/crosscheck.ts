import type { Location } from "@/lib/types";
import type { ParsedSheet } from "@/lib/ingest";

/**
 * Deterministic cross-check of LLM-extracted location data against the parsed
 * spreadsheet (SheetJS output is authoritative — it comes from the file itself).
 *
 * - If the sheet states a value and the LLM disagrees → keep the SHEET value,
 *   mark the field conflicting (evidence: cell ref).
 * - If the sheet cell is blank but the LLM provided a value → keep the LLM value
 *   but mark it uncertain (not confirmed by the schedule).
 * - Blank-sheet cells the LLM "filled in" (e.g. an invented year_built) become
 *   null again — the model may not invent what the file does not state.
 */

const num = (v: string | undefined): number | null => {
  if (v == null || String(v).trim() === "") return null;
  const n = Number(String(v).replace(/[^0-9.\-]/g, ""));
  return Number.isFinite(n) ? n : null;
};

const same = (a: number | null | undefined, b: number | null | undefined) =>
  (a ?? null) === (b ?? null) || (a != null && b != null && Math.abs(a - b) < 1);

export interface CrossCheckResult {
  locations: Location[] | null;
  uncertain_fields: string[];
  conflicting_fields: string[];
  corrections: string[];
}

export function crossCheckLocations(
  extraction: { locations?: any[] | null },
  sheets: ParsedSheet[],
): CrossCheckResult {
  const out = extraction.locations ? [...(extraction.locations as Location[])] : null;
  const uncertain: string[] = [];
  const conflicting: string[] = [];
  const corrections: string[] = [];
  if (!out || !sheets.length) {
    return { locations: out ?? null, uncertain_fields: uncertain, conflicting_fields: conflicting, corrections };
  }

  // find the location sheet (largest row count with a "Building" column)
  const locSheet = sheets
    .filter((s) => s.headers.some((h) => /building/i.test(h)))
    .sort((a, b) => b.rows.length - a.rows.length)[0];
  if (!locSheet) return { locations: out, uncertain_fields: uncertain, conflicting_fields: conflicting, corrections };

  out.forEach((loc, i) => {
    const row = locSheet.rows[i];
    if (!row) return;
    const ref = row.ref;
    const updates: Partial<Location> = {};

    const checkNum = (key: "building_value" | "contents_value" | "business_interruption_value", header: string) => {
      const sheetVal = num(row.cells[header]);
      if (sheetVal != null && !same(sheetVal, loc[key] as number | null)) {
        updates[key] = sheetVal;
        conflicting.push(`locations[${i}].${key} (LLM said ${loc[key]}, sheet says ${sheetVal} @ ${ref})`);
        corrections.push(`locations[${i}].${key}`);
      } else if (sheetVal == null && loc[key] != null) {
        const blank = String(row.cells[header] ?? "").trim() === "";
        if (blank) {
          uncertain.push(`locations[${i}].${key} (LLM value ${loc[key]} not confirmed by sheet @ ${ref})`);
        }
      }
    };
    checkNum("building_value", "Building Value");
    checkNum("contents_value", "Contents Value");
    checkNum("business_interruption_value", "Business Interruption");

    const year = num(row.cells["Year Built"]);
    if (String(row.cells["Year Built"] ?? "").trim() === "") {
      if (loc.year_built != null) {
        updates.year_built = null; // the model invented it — the sheet does not state it
        corrections.push(`locations[${i}].year_built (blank in sheet; LLM value ${loc.year_built} discarded)`);
      }
    } else if (year != null && loc.year_built != year) {
      updates.year_built = year;
      conflicting.push(`locations[${i}].year_built (LLM said ${loc.year_built}, sheet says ${year} @ ${ref})`);
      corrections.push(`locations[${i}].year_built`);
    }

    const construction = String(row.cells["Construction"] ?? "").trim();
    if (construction === "" && loc.construction_type != null) {
      (updates as any).construction_type = null;
      corrections.push(`locations[${i}].construction_type (blank in sheet; LLM value discarded)`);
    } else if (construction && loc.construction_type && !construction.toLowerCase().includes(loc.construction_type.toLowerCase().slice(0, 8))) {
      updates.construction_type = construction;
      conflicting.push(`locations[${i}].construction_type @ ${ref}`);
      corrections.push(`locations[${i}].construction_type`);
    }

    Object.assign(loc, updates);
  });

  return { locations: out, uncertain_fields: uncertain, conflicting_fields: conflicting, corrections };
}
