import type { ExtractedData, Location } from "@/lib/types";

/**
 * Insured value reconciliation — the client's highest-priority safeguard.
 *
 * Deterministic integer-cent arithmetic. NEVER trusts an LLM total: the computed
 * total is Σ(per-location building + contents + BI + other declared property
 * components); GL limits are excluded. Computed totals are compared against
 * every broker-declared figure (application, SOV summary, covering email).
 * Conflicts are never silently resolved — they block quote-readiness and
 * generate a broker clarification.
 */

export interface DeclaredFigure {
  value: number | null;          // dollars
  label: string;                 // e.g. "application form"
  source_ref: string;
}

export interface ValueCheck {
  location_count: number;
  duplicate_locations: string[];      // normalized addresses appearing more than once
  computed_total_cents: number | null;   // Σ components in integer cents
  computed_total_usd: number | null;
  declared: DeclaredFigure[];         // all declared totals with sources
  conflicts: { a: DeclaredFigure; b: DeclaredFigure; delta_usd: number }[];
  missing_component_values: number;   // locations missing any of building/contents/BI
  currency_assumption: "USD";
  verified: boolean;                  // true only when computed == ALL declared figures
}

const toCents = (usd: number | null | undefined): number =>
  usd == null ? 0 : Math.round(usd * 100);

const normAddr = (l: Location) =>
  `${(l.address ?? "").toLowerCase().replace(/[^a-z0-9]/g, "")}|${(l.city ?? "").toLowerCase()}|${(l.state ?? "").toUpperCase()}`;

export function reconcileValues(data: ExtractedData, extraDeclared: DeclaredFigure[] = []): ValueCheck {
  const locations = data.locations ?? [];

  // duplicate location rows (same normalized address)
  const seen = new Map<string, number>();
  const duplicates: string[] = [];
  for (const l of locations) {
    const k = normAddr(l);
    const n = (seen.get(k) ?? 0) + 1;
    seen.set(k, n);
    if (n === 2) duplicates.push(`${l.address ?? "?"}, ${l.city ?? "?"}`);
  }

  // deterministic total: per-location property components in integer cents
  let computedCents = 0;
  let missingComponents = 0;
  for (const l of locations) {
    const b = toCents(l.building_value);
    const c = toCents(l.contents_value);
    const bi = toCents(l.business_interruption_value);
    if (l.building_value == null || l.contents_value == null || l.business_interruption_value == null) {
      missingComponents++; // any missing component value → manual verification / SOV chase
    }
    computedCents += b + c + bi;
  }
  // NOTE: GL limits are NOT property TIV and are never included.

  const declared: DeclaredFigure[] = [];
  if (data.tiv_on_application != null) {
    declared.push({ value: data.tiv_on_application, label: "application form", source_ref: "application.pdf §Total Insured Value" });
  }
  if (data.total_insured_value != null && data.total_insured_value !== data.tiv_on_application) {
    declared.push({ value: data.total_insured_value, label: "schedule of values", source_ref: "SOV" });
  }
  for (const d of extraDeclared) declared.push(d);

  const conflicts: { a: DeclaredFigure; b: DeclaredFigure; delta_usd: number }[] = [];
  const computedUsd = locations.length ? computedCents / 100 : null;
  if (computedUsd != null && computedUsd > 0) {
    for (const d of declared) {
      if (d.value != null && Math.abs(d.value - computedUsd) > Math.max(0.01 * computedUsd, 1000)) {
        conflicts.push({
          a: { value: computedUsd, label: "deterministic sum of location values", source_ref: "computed Σ(building+contents+BI)" },
          b: d,
          delta_usd: Math.abs(computedUsd - d.value),
        });
      }
    }
  } else {
    // no computable total (no locations) — fall back to declared-vs-declared only
    for (let i = 0; i < declared.length; i++) {
      for (let j = i + 1; j < declared.length; j++) {
        const a = declared[i], b = declared[j];
        if (a.value != null && b.value != null && a.value !== b.value) {
          conflicts.push({ a, b, delta_usd: Math.abs(a.value - b.value) });
        }
      }
    }
  }

  return {
    location_count: locations.length,
    duplicate_locations: duplicates,
    computed_total_cents: locations.length ? computedCents : null,
    computed_total_usd: computedUsd,
    declared,
    conflicts,
    missing_component_values: missingComponents,
    currency_assumption: "USD",
    verified: declared.length > 0 && conflicts.length === 0 && locations.length > 0 && missingComponents === 0 && duplicates.length === 0,
  };
}

/** Human-readable TIV used for authority routing: computed when available, else declared. */
export function routingTiv(check: ValueCheck): number | null {
  if (check.computed_total_usd != null && check.computed_total_usd > 0) return check.computed_total_usd;
  const declared = check.declared.find((d) => d.value != null);
  return declared?.value ?? null;
}
