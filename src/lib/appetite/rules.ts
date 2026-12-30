/**
 * Tarnfield underwriting appetite guide — VERSION 1.
 *
 * ⚠️ ASSUMPTIONS: These rules are entirely fictional, created for the
 * demonstration. They are NOT real Tarnfield policies. They are configurable
 * (add a new version to this file and bump the version number — every
 * assessment records the rule version used).
 */

export type RuleKind = "industry" | "limit" | "geo" | "claims" | "authority" | "escalation";

export type RuleResult = "within" | "outside" | "higher_authority" | "cannot_assess" | "na";

export interface AppetiteRule {
  version: number;
  code: string;
  title: string;
  kind: RuleKind;
  params: Record<string, unknown>;
  description: string;
}

export const APPETITE_VERSION = 1;

export const APPETITE_RULES_V1: AppetiteRule[] = [
  {
    version: 1,
    code: "IND-EXCLUDED",
    title: "Excluded industries",
    kind: "industry",
    params: {
      excluded: [
        "Heavy Manufacturing",
        "Oil & Gas Extraction",
        "Mining / Quarrying",
        "Fireworks / Pyrotechnics",
        "Aviation",
        "Waste Management / Recycling",
        "Cannabis",
        "Construction – Large / General",
      ],
    },
    description: "Tarnfield does not write heavy manufacturing, oil & gas, mining, pyrotechnics, aviation, waste management, cannabis, or large/general construction. Any match is an immediate decline.",
  },
  {
    version: 1,
    code: "IND-ELIGIBLE",
    title: "Eligible industries",
    kind: "industry",
    params: {
      eligible: [
        "Artisan/Small Contractor",
        "Building Services / Janitorial",
        "Retail",
        "Office / Professional Services",
        "Food Service / Restaurant",
        "Warehousing / Distribution",
        "Light Manufacturing",
        "Wholesale Trade",
        "Fitness / Recreation",
        "Automotive Services",
        "Other / Unclassified",
      ],
    },
    description: "Industries Tarnfield actively writes. 'Other / Unclassified' requires manual verification of activities.",
  },
  {
    version: 1,
    code: "LIM-TIV",
    title: "Total insured value limit",
    kind: "limit",
    params: { quote_max: 5_000_000, refer_max: 10_000_000 },
    description: "TIV up to $5,000,000 within underwriter authority. $5M–$10M requires senior underwriter referral. Above $10M is outside appetite.",
  },
  {
    version: 1,
    code: "LIM-LOCATION",
    title: "Single location value limit",
    kind: "limit",
    params: { single_location_max: 3_500_000 },
    description: "No single location may exceed $3,500,000 building+contents+BI; above that requires senior authority.",
  },
  {
    version: 1,
    code: "GEO-STATES",
    title: "Geographic eligibility",
    kind: "geo",
    params: {
      eligible_states: [
        "AL","AZ","AR","CA","CO","CT","DE","FL","GA","ID","IL","IN","IA","KS","KY","LA","ME","MD","MA","MI","MN","MS","MO","MT","NE","NV","NH","NJ","NM","NY","NC","ND","OH","OK","OR","PA","RI","SC","SD","TN","TX","UT","VT","VA","WA","WV","WI","WY",
      ],
      excluded_states: ["AK", "HI", "PR", "GU", "VI"],
    },
    description: "Tarnfield writes in the 48 contiguous states. AK, HI and territories are excluded.",
  },
  {
    version: 1,
    code: "GEO-WIND",
    title: "Coastal wind exposure",
    kind: "geo",
    params: { wind_refer_states: ["FL", "LA", "TX"], coastal_counties: ["Miami-Dade", "Broward", "Palm Beach", "Harris", "Galveston", "Orleans", "Jefferson"] },
    description: "Locations in wind-prone coastal counties require senior underwriter referral (assumption: county captured in location address).",
  },
  {
    version: 1,
    code: "CLM-HISTORY",
    title: "Claims history criteria",
    kind: "claims",
    params: { lookback_years: 3, max_claims: 2, refer_claim_amount: 100_000, decline_claims: 4 },
    description: "More than 2 claims in the last 3 years requires referral; 4 or more is a decline. Any single claim of $100,000+ in the last 3 years requires senior referral.",
  },
  {
    version: 1,
    code: "PROP-AGE",
    title: "Building age",
    kind: "escalation",
    params: { pre_year: 1970 },
    description: "Buildings constructed before 1970 require documented updates to roof, wiring and plumbing, or senior referral.",
  },
  {
    version: 1,
    code: "ESC-FOOD",
    title: "Restaurant cooking operations",
    kind: "escalation",
    params: {},
    description: "Food service risks must confirm an UL300 wet-chemical suppression system; without confirmation, cannot assess.",
  },
  {
    version: 1,
    code: "AUTH-LIMITS",
    title: "Underwriting authority limits",
    kind: "authority",
    params: {
      underwriter_max: 5_000_000,
      senior_max: 10_000_000,
    },
    description: "Standard underwriters may quote up to $5M TIV; between $5M and $10M a senior underwriter must co-sign; above $10M is CUO-only and outside appetite.",
  },
];

/** Deterministic appetite assessment — no LLM involved in rule evaluation. */
export interface AppetiteInput {
  industry_class: string | null;
  business_activities: string | null;
  tiv_usd: number | null;
  locations: { address: string; city: string; state: string; county?: string; building_value: number | null; contents_value: number | null; business_interruption_value: number | null; year_built: number | null }[] | null;
  claims: { date: string; amount_paid: number | null; description: string }[] | null;
  requested_coverages: string[] | null;
}

export interface RuleAssessment {
  rule_code: string;
  rule_title: string;
  result: RuleResult;
  evidence: string;
  explanation: string;
}

const yearsAgo = (iso: string, n: number) => new Date(iso).getTime() > Date.now() - n * 365.25 * 24 * 3600 * 1000;

export function assessRule(rule: AppetiteRule, input: AppetiteInput): RuleAssessment {
  const p = rule.params as any;
  switch (rule.code) {
    case "IND-EXCLUDED": {
      if (!input.industry_class) {
        return { rule_code: rule.code, rule_title: rule.title, result: "cannot_assess", evidence: "industry_class missing", explanation: "Industry classification missing — cannot determine exclusions." };
      }
      const excluded: string[] = p.excluded;
      if (excluded.includes(input.industry_class)) {
        return { rule_code: rule.code, rule_title: rule.title, result: "outside", evidence: `industry_class = "${input.industry_class}"`, explanation: `Industry "${input.industry_class}" is on the excluded list — decline per ${rule.code}.` };
      }
      return { rule_code: rule.code, rule_title: rule.title, result: "within", evidence: `industry_class = "${input.industry_class}" not in excluded list`, explanation: "Industry not excluded." };
    }
    case "IND-ELIGIBLE": {
      if (!input.industry_class) {
        return { rule_code: rule.code, rule_title: rule.title, result: "cannot_assess", evidence: "industry_class missing", explanation: "Cannot confirm eligibility without classification." };
      }
      const eligible: string[] = p.eligible;
      if (eligible.includes(input.industry_class)) {
        const note = input.industry_class === "Other / Unclassified" ? " (manual verification of activities required)" : "";
        return { rule_code: rule.code, rule_title: rule.title, result: "within", evidence: `industry_class = "${input.industry_class}"`, explanation: `Industry is eligible${note}.` };
      }
      return { rule_code: rule.code, rule_title: rule.title, result: "na", evidence: `industry_class = "${input.industry_class}" (not in eligible list; exclusion checked separately)`, explanation: "Not in the eligible list — IND-EXCLUDED governs whether this is a decline." };
    }
    case "LIM-TIV": {
      if (input.tiv_usd == null) {
        return { rule_code: rule.code, rule_title: rule.title, result: "cannot_assess", evidence: "total_insured_value missing", explanation: "TIV unknown — cannot assess exposure limits." };
      }
      if (input.tiv_usd > p.refer_max) {
        return { rule_code: rule.code, rule_title: rule.title, result: "outside", evidence: `TIV $${input.tiv_usd.toLocaleString("en-US")} > $${p.refer_max.toLocaleString("en-US")}`, explanation: "TIV exceeds the maximum $10M — outside appetite." };
      }
      if (input.tiv_usd > p.quote_max) {
        return { rule_code: rule.code, rule_title: rule.title, result: "higher_authority", evidence: `TIV $${input.tiv_usd.toLocaleString("en-US")} > quote authority $${p.quote_max.toLocaleString("en-US")}`, explanation: "TIV requires senior underwriter referral." };
      }
      return { rule_code: rule.code, rule_title: rule.title, result: "within", evidence: `TIV $${input.tiv_usd.toLocaleString("en-US")} ≤ $${p.quote_max.toLocaleString("en-US")}`, explanation: "TIV within underwriter authority." };
    }
    case "LIM-LOCATION": {
      const locs = input.locations ?? [];
      if (locs.length === 0) {
        return { rule_code: rule.code, rule_title: rule.title, result: "cannot_assess", evidence: "no location values extracted", explanation: "Location schedule missing." };
      }
      const worst = locs.map((l) => (l.building_value ?? 0) + (l.contents_value ?? 0) + (l.business_interruption_value ?? 0));
      const max = Math.max(...worst);
      if (max > p.single_location_max) {
        return { rule_code: rule.code, rule_title: rule.title, result: "higher_authority", evidence: `max single-location value $${max.toLocaleString("en-US")} > $${p.single_location_max.toLocaleString("en-US")}`, explanation: "A single location exceeds the per-location limit — senior referral required." };
      }
      return { rule_code: rule.code, rule_title: rule.title, result: "within", evidence: `max single-location value $${max.toLocaleString("en-US")} ≤ $${p.single_location_max.toLocaleString("en-US")}`, explanation: "All locations within limit." };
    }
    case "GEO-STATES": {
      const locs = input.locations ?? [];
      if (locs.length === 0) return { rule_code: rule.code, rule_title: rule.title, result: "cannot_assess", evidence: "no locations extracted", explanation: "No locations to geographically assess." };
      const bad = locs.filter((l) => p.excluded_states.includes((l.state || "").toUpperCase()));
      if (bad.length) {
        return { rule_code: rule.code, rule_title: rule.title, result: "outside", evidence: `location state(s): ${bad.map((l) => l.state).join(", ")}`, explanation: "Location in a state outside Tarnfield's writing territory." };
      }
      const missing = locs.filter((l) => !l.state || !p.eligible_states.includes(l.state.toUpperCase()));
      if (missing.length) {
        return { rule_code: rule.code, rule_title: rule.title, result: "cannot_assess", evidence: `state missing/unrecognized on ${missing.length} location(s)`, explanation: "One or more locations missing a valid state." };
      }
      return { rule_code: rule.code, rule_title: rule.title, result: "within", evidence: `all ${locs.length} location(s) in eligible states`, explanation: "All locations in writing territory." };
    }
    case "GEO-WIND": {
      const locs = input.locations ?? [];
      const hits = locs.filter(
        (l) =>
          p.wind_refer_states.includes((l.state || "").toUpperCase()) &&
          p.coastal_counties.some((c: string) => `${l.address} ${l.city} ${l.county ?? ""}`.toLowerCase().includes(c.toLowerCase())),
      );
      if (hits.length) {
        return { rule_code: rule.code, rule_title: rule.title, result: "higher_authority", evidence: `coastal wind location: ${hits[0].city}, ${hits[0].state}`, explanation: "Coastal wind exposure — senior referral required." };
      }
      return { rule_code: rule.code, rule_title: rule.title, result: "within", evidence: "no coastal wind-exposed locations detected", explanation: "No coastal wind referral needed." };
    }
    case "CLM-HISTORY": {
      const all = input.claims;
      if (all == null) return { rule_code: rule.code, rule_title: rule.title, result: "cannot_assess", evidence: "claims history missing", explanation: "No claims data — cannot assess." };
      const recent = all.filter((c) => c.date && yearsAgo(c.date, p.lookback_years));
      const big = recent.filter((c) => (c.amount_paid ?? 0) >= p.refer_claim_amount);
      if (recent.length >= p.decline_claims) {
        return { rule_code: rule.code, rule_title: rule.title, result: "outside", evidence: `${recent.length} claims in last ${p.lookback_years}y`, explanation: "Claims frequency exceeds decline threshold." };
      }
      if (recent.length > p.max_claims) {
        return { rule_code: rule.code, rule_title: rule.title, result: "higher_authority", evidence: `${recent.length} claims in last ${p.lookback_years}y > ${p.max_claims}`, explanation: "Claims frequency requires senior referral." };
      }
      if (big.length) {
        return { rule_code: rule.code, rule_title: rule.title, result: "higher_authority", evidence: `claim of $${big[0].amount_paid?.toLocaleString("en-US")} on ${big[0].date}`, explanation: "Large loss requires senior referral." };
      }
      return { rule_code: rule.code, rule_title: rule.title, result: "within", evidence: `${recent.length} claims in last ${p.lookback_years}y, max claim $${Math.max(0, ...recent.map((c) => c.amount_paid ?? 0)).toLocaleString("en-US")}`, explanation: "Claims history within appetite." };
    }
    case "PROP-AGE": {
      const locs = input.locations ?? [];
      if (!locs.length) return { rule_code: rule.code, rule_title: rule.title, result: "cannot_assess", evidence: "no locations extracted", explanation: "Building ages unknown." };
      const old = locs.filter((l) => l.year_built != null && l.year_built < p.pre_year);
      const unknown = locs.filter((l) => l.year_built == null);
      if (old.length) {
        return { rule_code: rule.code, rule_title: rule.title, result: "higher_authority", evidence: `${old.length} building(s) built before ${p.pre_year} (e.g. ${old[0].year_built})`, explanation: "Pre-1970 building(s): require documented roof/wiring/plumbing updates or senior referral." };
      }
      if (unknown.length) {
        return { rule_code: rule.code, rule_title: rule.title, result: "cannot_assess", evidence: `${unknown.length} location(s) missing year_built`, explanation: "Building age unknown for some locations." };
      }
      return { rule_code: rule.code, rule_title: rule.title, result: "within", evidence: `all buildings built ${Math.min(...locs.map((l) => l.year_built!))} or later`, explanation: "Building ages acceptable." };
    }
    case "ESC-FOOD": {
      if (input.industry_class !== "Food Service / Restaurant") {
        return { rule_code: rule.code, rule_title: rule.title, result: "na", evidence: `industry ${input.industry_class}`, explanation: "Not a food service risk." };
      }
      const text = `${input.business_activities ?? ""}`.toLowerCase();
      if (text.includes("suppression") || text.includes("ul 300") || text.includes("ul300") || text.includes("wet chemical")) {
        return { rule_code: rule.code, rule_title: rule.title, result: "within", evidence: "suppression system mentioned in activities/notes", explanation: "Suppression system confirmed in submitted information." };
      }
      return { rule_code: rule.code, rule_title: rule.title, result: "cannot_assess", evidence: "no suppression-system confirmation found", explanation: "Food service risk: suppression system must be confirmed before quoting." };
    }
    default:
      return { rule_code: rule.code, rule_title: rule.title, result: "na", evidence: "", explanation: "Rule not applicable." };
  }
}

export function assessAll(rules: AppetiteRule[], input: AppetiteInput): RuleAssessment[] {
  return rules.map((r) => assessRule(r, input));
}

/** Overall roll-up: worst outcome wins (outside > higher_authority > cannot_assess > within). */
export function overallOutcome(assessments: RuleAssessment[]): RuleResult {
  const order: RuleResult[] = ["outside", "higher_authority", "cannot_assess", "within", "na"];
  let worst: RuleResult = "within";
  for (const a of assessments) {
    if (order.indexOf(a.result) < order.indexOf(worst)) worst = a.result;
  }
  return worst;
}

