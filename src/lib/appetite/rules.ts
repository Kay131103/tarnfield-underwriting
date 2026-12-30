/**
 * Tarnfield underwriting appetite guide — VERSION 2 (client discovery addendum).
 *
 * ⚠️ SYNTHETIC DEMONSTRATION ASSUMPTIONS — not real Tarnfield policies.
 * Aligned to the client addendum: accepted / referral / excluded industries,
 * building & geography considerations, GL limits ($1M/$2M), claims requirements
 * (5 years, document issued ≤ 90 days ago), authority thresholds
 * (≤$10M standard, ≤$50M senior, >$50M CUO). Every appetite exception and every
 * excluded/restricted industry produces a REFERRAL for human consideration —
 * nothing in this guide authorises an autonomous decline.
 */

export const APPETITE_VERSION = 2;
export const APPETITE_EFFECTIVE_DATE = "2027-01-01";

export type RuleKind =
  | "industry"
  | "limit"
  | "geo"
  | "claims"
  | "authority"
  | "escalation";

export type RuleResult =
  | "within"
  | "referral_required"   // appetite exception / excluded industry / insufficient authority
  | "cannot_assess"
  | "na";

export interface AppetiteRule {
  version: number;
  code: string;
  title: string;
  kind: RuleKind;
  params: Record<string, unknown>;
  description: string;
}

export const APPETITE_RULES_V2: AppetiteRule[] = [
  {
    version: 2,
    code: "IND-EXCLUDED",
    title: "Excluded or restricted industries",
    kind: "industry",
    params: {
      excluded: ["Explosives Manufacturing", "Fireworks / Pyrotechnics", "Nuclear Operations", "Hazardous Waste Processing"],
    },
    description:
      "Explosives, fireworks, nuclear and hazardous-waste operations are outside standard appetite. Per client procedure an excluded industry generates a REFERRAL for human consideration — never an autonomous decline.",
  },
  {
    version: 2,
    code: "IND-REFERRAL",
    title: "Industries requiring referral",
    kind: "industry",
    params: {
      referral: [
        "Food Service / Restaurant", // commercial cooking
        "Heavy Manufacturing",
        "Chemical Storage",
        "High-Hazard Industrial",
        "Construction – Large / General", // substantial combustible exposure proxy
        "Oil & Gas Extraction",
        "Mining / Quarrying",
        "Aviation",
        "Waste Management / Recycling",
        "Cannabis",
      ],
    },
    description:
      "Restaurants with commercial cooking, heavy manufacturing, chemical storage, high-hazard industrial operations and risks with substantial combustible exposure require underwriter referral.",
  },
  {
    version: 2,
    code: "IND-ACCEPTED",
    title: "Accepted industries",
    kind: "industry",
    params: {
      accepted: [
        "Office / Professional Services",
        "Building Services / Janitorial",
        "Retail",
        "Wholesale Trade",
        "Warehousing / Distribution",
        "Light Manufacturing",
        "Artisan/Small Contractor",
        "Automotive Services",
        "Fitness / Recreation",
        "Other / Unclassified",
      ],
    },
    description:
      "Professional services, administrative offices, non-hazardous retail, low-risk wholesale, non-hazardous warehousing and light manufacturing (subject to rule conditions). 'Other / Unclassified' requires manual verification of activities.",
  },
  {
    version: 2,
    code: "LIM-TIV",
    title: "Property exposure & authority thresholds",
    kind: "limit",
    params: { standard_max: 10_000_000, senior_max: 50_000_000 },
    description:
      "TIV ≤ $10,000,000: standard underwriter authority. $10M–$50M: senior underwriter. > $50M: Chief Underwriting Officer. Routing is deterministic; an LLM cannot change it.",
  },
  {
    version: 2,
    code: "LIM-LOCATION",
    title: "Single location exposure",
    kind: "limit",
    params: { single_location_max: 3_500_000 },
    description: "A single insured location (building + contents + BI) above $3,500,000 is an appetite exception → referral.",
  },
  {
    version: 2,
    code: "GL-LIMITS",
    title: "General liability demonstration limits",
    kind: "limit",
    params: { per_occurrence: 1_000_000, aggregate: 2_000_000 },
    description:
      "Standard demonstration GL limits: $1,000,000 per occurrence / $2,000,000 aggregate. Requests above these limits trigger additional review (referral). Synthetic product assumption.",
  },
  {
    version: 2,
    code: "GEO-STATES",
    title: "Geographic eligibility (synthetic matrix)",
    kind: "geo",
    params: {
      eligible_states: ["AL","AZ","AR","CA","CO","CT","DE","GA","ID","IL","IN","IA","KS","KY","ME","MD","MA","MI","MN","MS","MO","MT","NE","NV","NH","NJ","NM","NY","NC","ND","OH","OK","OR","PA","RI","SC","SD","TN","TX","UT","VT","VA","WA","WV","WI","WY"],
      review_states: ["FL", "LA"],   // coastal wind review
      excluded_states: ["AK", "HI", "PR", "GU", "VI"],
    },
    description:
      "Synthetic state matrix for demonstration only — it does not imply actual licensing. FL/LA locations require wind review (referral); AK/HI/territories are excluded (referral to confirm appetite exception handling).",
  },
  {
    version: 2,
    code: "PROP-BUILDING",
    title: "Building characteristics requiring review",
    kind: "escalation",
    params: { pre_year: 1970 },
    description:
      "Buildings constructed before 1970, or with unknown construction type/year, require documented updates (roof, wiring, plumbing, sprinklers) or underwriter referral.",
  },
  {
    version: 2,
    code: "ESC-FOOD",
    title: "Restaurant commercial cooking",
    kind: "escalation",
    params: {},
    description:
      "Restaurants with commercial cooking are a referral industry; they additionally require confirmation of an UL 300 wet-chemical suppression system before a quote can be prepared.",
  },
  {
    version: 2,
    code: "CLM-HISTORY",
    title: "Claims history requirements",
    kind: "claims",
    params: {
      lookback_years: 5,
      doc_max_age_days: 90,
      frequent_claims: 3,        // ≥3 claims in 5y → referral (unusually frequent)
      severe_claim_amount: 250_000, // ≥$250k paid → referral (unusually severe)
    },
    description:
      "Five years of claims history is mandatory; the loss-run document must have been issued within the previous 90 days. ≥3 claims in 5 years or any claim ≥$250,000 is 'unusually severe or frequent' → referral. A missing history is never treated as zero claims.",
  },
  {
    version: 2,
    code: "AUTH-LIMITS",
    title: "Underwriting authority limits",
    kind: "authority",
    params: { standard_max: 10_000_000, senior_max: 50_000_000 },
    description:
      "Underwriters may quote TIV ≤ $10M; senior underwriters ≤ $50M; CUO above $50M. Every appetite exception must be referred. Exceptions are resolved at senior level minimum (configurable escalation).",
  },
  {
    version: 2,
    code: "EXC-PROCEDURE",
    title: "Exception and referral procedure",
    kind: "escalation",
    params: { minimum_exception_resolver: "senior" },
    description:
      "All appetite exceptions and excluded industries are referred to an authorised human. Minimum escalation for exception resolution: senior underwriting review (configurable). Referral decisions are recorded with rationale and may initiate higher-authority review.",
  },
];

/** Deterministic appetite assessment — no LLM involved in rule evaluation. */
export interface AppetiteInput {
  industry_class: string | null;
  business_activities: string | null;
  tiv_usd: number | null;              // broker-declared TIV (for authority routing)
  computed_property_tiv_cents: number | null; // deterministic Σ per-location values
  gl_limits_requested?: { per_occurrence: number | null; aggregate: number | null } | null;
  locations: {
    address: string;
    city: string;
    state: string;
    county?: string;
    building_value: number | null;
    contents_value: number | null;
    business_interruption_value: number | null;
    year_built: number | null;
    construction_type: string | null;
  }[] | null;
  claims: { date: string; amount_paid: number | null; description: string }[] | null;
  claims_doc: { issued_date: string | null; covers_years: number | null } | null;
  requested_coverages: string[] | null;
}

export interface RuleAssessment {
  rule_code: string;
  rule_title: string;
  result: RuleResult;
  evidence: string;
  explanation: string;
}

const yearsAgo = (iso: string, n: number) =>
  new Date(iso).getTime() > Date.now() - n * 365.25 * 24 * 3600 * 1000;

export function assessRule(rule: AppetiteRule, input: AppetiteInput): RuleAssessment {
  const p = rule.params as any;
  switch (rule.code) {
    case "IND-EXCLUDED": {
      if (!input.industry_class) {
        return { rule_code: rule.code, rule_title: rule.title, result: "cannot_assess", evidence: "industry_class missing", explanation: "Industry classification missing — exclusions cannot be checked." };
      }
      const excluded: string[] = p.excluded;
      if (excluded.includes(input.industry_class)) {
        return { rule_code: rule.code, rule_title: rule.title, result: "referral_required", evidence: `industry_class = "${input.industry_class}"`, explanation: `Excluded industry "${input.industry_class}" — referred for human consideration per client procedure (never auto-declined).` };
      }
      return { rule_code: rule.code, rule_title: rule.title, result: "within", evidence: `industry_class = "${input.industry_class}" not excluded`, explanation: "Industry not excluded." };
    }
    case "IND-REFERRAL": {
      if (!input.industry_class) {
        return { rule_code: rule.code, rule_title: rule.title, result: "cannot_assess", evidence: "industry_class missing", explanation: "Cannot determine referral industries without classification." };
      }
      const referral: string[] = p.referral;
      if (referral.includes(input.industry_class)) {
        return { rule_code: rule.code, rule_title: rule.title, result: "referral_required", evidence: `industry_class = "${input.industry_class}"`, explanation: `"${input.industry_class}" is a referral industry — underwriter referral required.` };
      }
      return { rule_code: rule.code, rule_title: rule.title, result: "within", evidence: `industry_class = "${input.industry_class}"`, explanation: "No referral trigger by industry." };
    }
    case "IND-ACCEPTED": {
      if (!input.industry_class) {
        return { rule_code: rule.code, rule_title: rule.title, result: "cannot_assess", evidence: "industry_class missing", explanation: "Cannot confirm eligibility without classification." };
      }
      const accepted: string[] = p.accepted;
      if (accepted.includes(input.industry_class)) {
        const note = input.industry_class === "Other / Unclassified" ? " (manual verification of activities required)" : "";
        return { rule_code: rule.code, rule_title: rule.title, result: "within", evidence: `industry_class = "${input.industry_class}"`, explanation: `Accepted industry${note}.` };
      }
      return { rule_code: rule.code, rule_title: rule.title, result: "na", evidence: `industry_class = "${input.industry_class}"`, explanation: "Not in accepted list — exclusion/referral rules govern." };
    }
    case "LIM-TIV": {
      const tiv = input.computed_property_tiv_cents != null ? input.computed_property_tiv_cents / 100 : input.tiv_usd;
      if (tiv == null) {
        return { rule_code: rule.code, rule_title: rule.title, result: "cannot_assess", evidence: "total insured value missing or unreconciled", explanation: "Insured value not established — cannot route authority." };
      }
      if (tiv > p.senior_max) {
        return { rule_code: rule.code, rule_title: rule.title, result: "referral_required", evidence: `TIV $${tiv.toLocaleString("en-US")} > $${p.senior_max.toLocaleString("en-US")} → CUO`, explanation: "Exposure above $50M requires Chief Underwriting Officer review." };
      }
      if (tiv > p.standard_max) {
        return { rule_code: rule.code, rule_title: rule.title, result: "referral_required", evidence: `TIV $${tiv.toLocaleString("en-US")} > standard authority $${p.standard_max.toLocaleString("en-US")} → senior`, explanation: "Exposure above $10M requires senior underwriter review." };
      }
      return { rule_code: rule.code, rule_title: rule.title, result: "within", evidence: `TIV $${tiv.toLocaleString("en-US")} ≤ $${p.standard_max.toLocaleString("en-US")}`, explanation: "Within standard underwriting authority." };
    }
    case "LIM-LOCATION": {
      const locs = input.locations ?? [];
      if (!locs.length) return { rule_code: rule.code, rule_title: rule.title, result: "cannot_assess", evidence: "no location values extracted", explanation: "Location schedule missing." };
      const max = Math.max(...locs.map((l) => (l.building_value ?? 0) + (l.contents_value ?? 0) + (l.business_interruption_value ?? 0)));
      if (max > p.single_location_max) {
        return { rule_code: rule.code, rule_title: rule.title, result: "referral_required", evidence: `max single-location value $${max.toLocaleString("en-US")} > $${p.single_location_max.toLocaleString("en-US")}`, explanation: "Single-location exposure is an appetite exception → referral." };
      }
      return { rule_code: rule.code, rule_title: rule.title, result: "within", evidence: `max single-location value $${max.toLocaleString("en-US")}`, explanation: "All single-location exposures within limit." };
    }
    case "GL-LIMITS": {
      if (!(input.requested_coverages ?? []).includes("general_liability")) {
        return { rule_code: rule.code, rule_title: rule.title, result: "na", evidence: "GL not requested", explanation: "Liability limits rule not applicable." };
      }
      const gl = input.gl_limits_requested;
      if (!gl || (gl.per_occurrence == null && gl.aggregate == null)) {
        return { rule_code: rule.code, rule_title: rule.title, result: "cannot_assess", evidence: "requested GL limits not stated", explanation: "Requested liability limits must be captured for GL submissions." };
      }
      const over = (gl.per_occurrence ?? 0) > p.per_occurrence || (gl.aggregate ?? 0) > p.aggregate;
      if (over) {
        return { rule_code: rule.code, rule_title: rule.title, result: "referral_required", evidence: `requested limits ${gl.per_occurrence ?? "?"}/${gl.aggregate ?? "?"} > 1M/2M`, explanation: "Requested liability limits above the standard demonstration limits → additional review." };
      }
      return { rule_code: rule.code, rule_title: rule.title, result: "within", evidence: `requested limits ${gl.per_occurrence ?? "—"}/${gl.aggregate ?? "—"} within 1M/2M`, explanation: "GL limits within standard demonstration limits." };
    }
    case "GEO-STATES": {
      const locs = input.locations ?? [];
      if (!locs.length) return { rule_code: rule.code, rule_title: rule.title, result: "cannot_assess", evidence: "no locations extracted", explanation: "No locations to geographically assess." };
      const excluded = locs.filter((l) => p.excluded_states.includes((l.state || "").toUpperCase()));
      if (excluded.length) {
        return { rule_code: rule.code, rule_title: rule.title, result: "referral_required", evidence: `location state(s): ${excluded.map((l) => l.state).join(", ")}`, explanation: "Location outside the synthetic eligibility matrix → referred for human consideration." };
      }
      const review = locs.filter((l) => p.review_states.includes((l.state || "").toUpperCase()));
      if (review.length) {
        return { rule_code: rule.code, rule_title: rule.title, result: "referral_required", evidence: `coastal wind review: ${review.map((l) => l.city + ", " + l.state).join("; ")}`, explanation: "Locations in wind-review states require underwriter referral." };
      }
      const unknown = locs.filter((l) => !l.state || !p.eligible_states.includes(l.state.toUpperCase()));
      if (unknown.length) {
        return { rule_code: rule.code, rule_title: rule.title, result: "cannot_assess", evidence: `state missing/unrecognized on ${unknown.length} location(s)`, explanation: "One or more locations missing a valid state." };
      }
      return { rule_code: rule.code, rule_title: rule.title, result: "within", evidence: `all ${locs.length} location(s) in eligible states`, explanation: "All locations within the synthetic eligibility matrix." };
    }
    case "PROP-BUILDING": {
      const locs = input.locations ?? [];
      if (!locs.length) return { rule_code: rule.code, rule_title: rule.title, result: "cannot_assess", evidence: "no locations extracted", explanation: "Building details missing." };
      const old = locs.filter((l) => l.year_built != null && l.year_built < p.pre_year);
      const unknown = locs.filter((l) => l.year_built == null || !l.construction_type);
      if (old.length) {
        return { rule_code: rule.code, rule_title: rule.title, result: "referral_required", evidence: `${old.length} building(s) built before ${p.pre_year} (e.g. ${old[0].year_built})`, explanation: "Pre-1970 building(s): require documented updates (roof/wiring/plumbing/sprinklers) or referral." };
      }
      if (unknown.length) {
        return { rule_code: rule.code, rule_title: rule.title, result: "cannot_assess", evidence: `${unknown.length} location(s) missing year built / construction type`, explanation: "Incomplete building details." };
      }
      return { rule_code: rule.code, rule_title: rule.title, result: "within", evidence: `all buildings built ${Math.min(...locs.map((l) => l.year_built!))} or later with stated construction`, explanation: "Building characteristics acceptable." };
    }
    case "ESC-FOOD": {
      if (input.industry_class !== "Food Service / Restaurant") {
        return { rule_code: rule.code, rule_title: rule.title, result: "na", evidence: `industry ${input.industry_class}`, explanation: "Not a restaurant risk." };
      }
      const text = `${input.business_activities ?? ""}`.toLowerCase();
      if (text.includes("suppression") || text.includes("ul 300") || text.includes("ul300") || text.includes("wet chemical")) {
        return { rule_code: rule.code, rule_title: rule.title, result: "within", evidence: "suppression system confirmed in submitted information", explanation: "Commercial cooking suppression confirmed (industry referral still applies)." };
      }
      return { rule_code: rule.code, rule_title: rule.title, result: "cannot_assess", evidence: "no UL 300 suppression confirmation found", explanation: "Restaurant with commercial cooking: suppression system must be confirmed." };
    }
    case "CLM-HISTORY": {
      const all = input.claims;
      if (all == null && !input.claims_doc) {
        return { rule_code: rule.code, rule_title: rule.title, result: "cannot_assess", evidence: "claims history missing (never treated as zero claims)", explanation: "Five years of claims history is mandatory — clarification required." };
      }
      const doc = input.claims_doc;
      if (doc?.issued_date) {
        const ageDays = (Date.now() - new Date(doc.issued_date).getTime()) / 86_400_000;
        if (ageDays > p.doc_max_age_days) {
          return { rule_code: rule.code, rule_title: rule.title, result: "cannot_assess", evidence: `loss-run document issued ${doc.issued_date} (${Math.round(ageDays)} days ago > ${p.doc_max_age_days})`, explanation: "Claims document is stale — request a current loss run issued within 90 days." };
        }
      } else if (doc == null && all != null) {
        // claims data extracted from the application, no separate loss-run doc
      } else {
        return { rule_code: rule.code, rule_title: rule.title, result: "cannot_assess", evidence: "loss-run document issued date unknown", explanation: "Cannot verify document recency (must be issued within 90 days)." };
      }
      const recent = (all ?? []).filter((c) => c.date && yearsAgo(c.date, p.lookback_years));
      const severe = recent.filter((c) => (c.amount_paid ?? 0) >= p.severe_claim_amount);
      if (recent.length >= p.frequent_claims) {
        return { rule_code: rule.code, rule_title: rule.title, result: "referral_required", evidence: `${recent.length} claims in last ${p.lookback_years}y (≥${p.frequent_claims})`, explanation: "Unusually frequent claims → underwriter referral." };
      }
      if (severe.length) {
        return { rule_code: rule.code, rule_title: rule.title, result: "referral_required", evidence: `claim of $${severe[0].amount_paid?.toLocaleString("en-US")} on ${severe[0].date} (≥$${p.severe_claim_amount.toLocaleString("en-US")})`, explanation: "Unusually severe claim → underwriter referral." };
      }
      return { rule_code: rule.code, rule_title: rule.title, result: "within", evidence: `${recent.length} claims in last ${p.lookback_years}y; max paid $${Math.max(0, ...recent.map((c) => c.amount_paid ?? 0)).toLocaleString("en-US")}`, explanation: "Claims history within requirements." };
    }
    case "AUTH-LIMITS": {
      const tiv = input.computed_property_tiv_cents != null ? input.computed_property_tiv_cents / 100 : input.tiv_usd;
      if (tiv == null) {
        return { rule_code: rule.code, rule_title: rule.title, result: "cannot_assess", evidence: "TIV unreconciled", explanation: "Authority routing requires an established insured value." };
      }
      let authority: string;
      if (tiv <= p.standard_max) authority = "standard underwriter (≤$10M)";
      else if (tiv <= p.senior_max) authority = "senior underwriter ($10M–$50M)";
      else authority = "Chief Underwriting Officer (>$50M)";
      return { rule_code: rule.code, rule_title: rule.title, result: "within", evidence: `required reviewing authority: ${authority}`, explanation: `Deterministic authority routing: ${authority}.` };
    }
    case "EXC-PROCEDURE": {
      return {
        rule_code: rule.code, rule_title: rule.title, result: "within",
        evidence: "standing procedure",
        explanation: "All appetite exceptions are referred; minimum exception resolver: senior underwriting review (configurable). Referrals are recorded human decisions.",
      };
    }
    default:
      return { rule_code: rule.code, rule_title: rule.title, result: "na", evidence: "", explanation: "Rule not applicable." };
  }
}

export function assessAll(rules: AppetiteRule[], input: AppetiteInput): RuleAssessment[] {
  return rules.map((r) => assessRule(r, input));
}

/** Overall roll-up: worst outcome wins. */
export function overallOutcome(assessments: RuleAssessment[]): RuleResult {
  const order: RuleResult[] = ["referral_required", "cannot_assess", "within", "na"];
  let worst: RuleResult = "within";
  for (const a of assessments) {
    if (order.indexOf(a.result) < order.indexOf(worst)) worst = a.result;
  }
  return worst;
}

/** Deterministic required reviewing authority from TIV (addendum-confirmed). */
export type Authority = "standard" | "senior" | "cuo";

export function requiredAuthority(tivUsd: number | null): Authority {
  if (tivUsd == null) return "standard";
  if (tivUsd <= 10_000_000) return "standard";
  if (tivUsd <= 50_000_000) return "senior";
  return "cuo";
}

export const AUTHORITY_RANK: Record<Authority, number> = { standard: 0, senior: 1, cuo: 2 };
