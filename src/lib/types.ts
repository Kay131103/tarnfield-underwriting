/** Shared types for the Tarnfield pipeline. */

export interface Location {
  address: string;
  city: string;
  state: string;
  county?: string;
  zip: string;
  building_value: number | null;
  contents_value: number | null;
  business_interruption_value: number | null;
  year_built: number | null;
  construction_type: string;
}

export interface ClaimRecord {
  date: string;
  description: string;
  amount_paid: number | null;
  reserves_outstanding?: number | null;
  status: string;
  source_ref?: string;
}

/** The standardized extracted-data shape (one row per key in extracted_fields). */
export interface ExtractedData {
  business_name: string | null;
  business_activities: string | null;
  industry_class: string | null;
  broker_name: string | null;
  broker_email: string | null;
  broker_phone: string | null;
  requested_coverages: string[] | null;
  policy_start_date: string | null;
  gl_limits_requested: { per_occurrence: number | null; aggregate: number | null; source_ref: string | null } | null;
  locations: Location[] | null;
  total_insured_value: number | null;
  tiv_on_application: number | null;
  claims_history: ClaimRecord[] | null;
  claims_doc_issued_date: string | null;
  employees: number | null;
  annual_revenue: number | null;
  notes: string | null;
}

export type FieldStatus = "extracted" | "missing" | "uncertain" | "conflicting";

export interface FieldWithMeta {
  key: keyof ExtractedData;
  value: ExtractedData[keyof ExtractedData];
  status: FieldStatus;
  confidence: number | null;
  source_doc_id: string | null;
  source_ref: string | null;
}

export const FIELD_KEYS: (keyof ExtractedData)[] = [
  "business_name",
  "business_activities",
  "industry_class",
  "broker_name",
  "broker_email",
  "broker_phone",
  "requested_coverages",
  "policy_start_date",
  "gl_limits_requested",
  "locations",
  "total_insured_value",
  "tiv_on_application",
  "claims_history",
  "claims_doc_issued_date",
  "employees",
  "annual_revenue",
  "notes",
];

export const MANDATORY_FIELDS: (keyof ExtractedData)[] = [
  "business_name",
  "business_activities",
  "industry_class",
  "broker_name",
  "requested_coverages",
  "policy_start_date",
  "locations",
  "total_insured_value",
];

export const INDUSTRY_CLASSES = [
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
  "Heavy Manufacturing",
  "Oil & Gas Extraction",
  "Mining / Quarrying",
  "Fireworks / Pyrotechnics",
  "Aviation",
  "Waste Management / Recycling",
  "Cannabis",
  "Construction – Large / General",
  "Other / Unclassified",
] as const;

