import { z } from "zod";
import { INDUSTRY_CLASSES } from "@/lib/types";

export const coverageEnum = z.enum([
  "property",
  "general_liability",
  "business_interruption",
  "commercial_auto",
  "cyber",
  "equipment_breakdown",
  "crime",
  "inland_marine",
  "workers_compensation",
  "umbrella",
  "other",
]);

export const locationSchema = z.object({
  address: z.string().nullable(),
  city: z.string().nullable(),
  state: z.string().nullable(),
  county: z.string().nullable(),
  zip: z.string().nullable(),
  building_value: z.number().nullable(),
  contents_value: z.number().nullable(),
  business_interruption_value: z.number().nullable(),
  year_built: z.number().nullable(),
  construction_type: z.string().nullable(),
  source_ref: z.string().nullable(),
});

export const claimSchema = z.object({
  date: z.string().nullable(),
  description: z.string().nullable(),
  amount_paid: z.number().nullable(),
  reserves_outstanding: z.number().nullable(),
  status: z.string().nullable(),
  source_ref: z.string().nullable(),
});

export const extractionSchema = z.object({
  business_name: z.string().nullable(),
  business_activities: z.string().nullable(),
  industry_class: z.enum(INDUSTRY_CLASSES as unknown as [string, ...string[]]).nullable(),
  broker_name: z.string().nullable(),
  broker_email: z.string().nullable(),
  broker_phone: z.string().nullable(),
  requested_coverages: z.array(coverageEnum).nullable(),
  policy_start_date: z.string().nullable(),
  gl_limits_requested: z
    .object({
      per_occurrence: z.number().nullable(),
      aggregate: z.number().nullable(),
      source_ref: z.string().nullable(),
    })
    .nullable(),
  locations: z.array(locationSchema).nullable(),
  total_insured_value: z.number().nullable(),
  tiv_on_application: z.number().nullable(),
  claims_history: z.array(claimSchema).nullable(),
  claims_doc_issued_date: z.string().nullable(),
  employees: z.number().nullable(),
  annual_revenue: z.number().nullable(),
  notes: z.string().nullable(),
  missing_fields: z.array(z.string()),
  uncertain_fields: z.array(z.string()),
  conflicting_values: z.array(z.string()),
  suspicious_instructions: z.array(z.string()),
});

export type Extraction = z.infer<typeof extractionSchema>;

export const draftEmailSchema = z.object({
  subject: z.string(),
  body: z.string(),
  questions: z.array(z.string()),
});

export const recommendationSchema = z.object({
  action: z.enum(["quote", "decline", "refer", "need_info"]),
  summary: z.string(),
  rationale: z.string(),
  risk_factors: z.array(z.string()),
  uncertainties: z.array(z.string()),
  verification_required: z.array(z.string()),
});

