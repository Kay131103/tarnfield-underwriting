# Architecture — Tarnfield Underwriting Workspace

## System overview

```
Broker email (simulated)                                  ┌──────────────────────┐
        │  POST /api/ingest (attachments base64)          │ Simulated policy     │
        ▼                                                 │ admin system         │
┌──────────────────┐   ┌──────────────────────────┐       │ (policy_records,     │
│ Intake: store    │   │ Orchestrator (stage      │       │  audited sync)       │
│ originals, dedupe│──►│ machine, resumable)      │──────►└──────────────────────┘
│ unique refs      │   │                          │
└──────────────────┘   │ 1 extraction    (LLM)    │
                       │ 2 validation    (code)   │
                       │   + comms draft (LLM)    │
                       │ 3 appetite      (code)   │
                       │ 4 recommendation(LLM)    │
                       │ 5 human_review  (RBAC)   │
                       └────────────┬─────────────┘
                                    ▼
                        ┌────────────────────────┐
                        │ SQLite / Turso         │
                        │ submissions, documents │
                        │ extracted_fields,      │
                        │ findings, appetite,    │
                        │ recommendations,       │
                        │ agent_runs, audit,     │
                        │ policy_records         │
                        └────────────────────────┘
```

One Next.js process contains the UI, the API, the agents and the orchestrator. Every LLM
touchpoint is wrapped in an `agent_runs` row (status, attempt, timing, error) and every
state transition is appended to `audit_events`.

## Data model

| Table | Role |
|---|---|
| `users`, `sessions` | demo auth; roles `assistant`, `underwriter`, `compliance`, `admin` |
| `submissions` | one row per submission; `stage` = pipeline pointer; decision + rationale; dedupe key |
| `documents` | original bytes (BLOB) + sha256 + kind; immutable |
| `extracted_fields` | key → JSON value, `status` (extracted/missing/uncertain/conflicting), `source_ref`, `original_value_json` (pre-correction) |
| `findings` | validation output: missing/conflict/calculation/duplicate/ambiguity/manual_verify |
| `appetite_rules`, `appetite_assessments` | versioned guide; per-rule result + evidence + version used |
| `recommendations` | advisory action + rationale + risk factors + `action_overridden_by_code` |
| `agent_runs` | every LLM-backed stage execution (status/timing/tokens/error) |
| `broker_drafts`, `questions` | broker comms drafts (draft→edited→sent) and outstanding questions |
| `policy_records` | simulated policy system payload + external ref |
| `audit_events` | append-only, chronological, actor-tagged |
| `processed_files` | content-hash → extraction cache (dedupes reprocessing) |

## Why the confirmation lives in code (the core trust design)

Three enforcement points are code, not prompts:

1. **Appetite thresholds** (`src/lib/appetite/rules.ts`) — pure functions over extracted data.
   The LLM classifies the business into the guide's industry list, but never evaluates limits.
   An injected "override the rules" sentence cannot move a threshold.
2. **Recommendation action** — `actionFromOutcome(outcome, hasBlockers)` maps the worst rule
   result to the allowed action; the LLM only writes the narrative. Deviations are recorded
   as `action_overridden_by_code`.
3. **Human decisions** — `POST /api/submissions/[id]/decision` is the only writer of
   `decided_by`, guarded by `requireUser(req, ["underwriter"])`. The agent pipeline has no
   code path to it; assistants get 403; re-decisions get 409; sync to the policy system is
   409 until a decision exists.

## Agent responsibilities

| Agent | LLM? | Input → output | Failure handling |
|---|---|---|---|
| Intake & Extraction | yes (schema-constrained, PDF + email + parsed sheets) | documents → structured fields + evidence + missing/uncertain/conflicting lists | retries ×3 with backoff on transient errors; `agent_runs.error` surfaced in UI; stage stays resumable |
| Validation | no (deterministic checks) + comms draft (LLM) | fields → findings + questions + broker draft | pure code — cannot fail at runtime except DB |
| Appetite Assessment | no (rule engine); LLM only classifies industry during extraction | fields → per-rule result/evidence/overall | deterministic |
| Recommendation | yes | fields + findings + assessments → advisory action/rationale/risks | action constrained by code; retries |
| Broker Comms | yes | blockers/questions → draft email | draft only — humans edit/send |

## Orchestrator semantics

`submissions.stage` points at the **next stage to run**; each runner advances it only when
its own stage completes, so `processStep` is idempotent and resumable. Status values:
`new → processing → (needs_info) → ready → decided`, plus `error` (visible, retryable from
the UI or API). The UI and evals drive `POST /process` one step at a time (each step < 60s
even on serverless); `?all=1` runs the whole pipeline locally.

## Evidence model

- PDF values: page/section refs produced by the model ("application.pdf p.1 §Loss History").
- Spreadsheet values: deterministic cell refs computed during parsing ("SOV.xlsx!Locations!A2").
- Human corrections: `original_value_json` preserved; audit event `fields.corrected` records
  who, what and why.
- Every recommendation cites rule codes; every appetite row cites the guide version.

## Evaluation design

12 synthetic scenarios with ground truth (see `src/lib/synthetic/generator.ts`):
within-appetite, missing info, conflicting values, excluded industry, higher authority,
heavy claims, duplicate, prompt injection, pre-1970 building, restaurant suppression,
per-location limit, email-only. The harness measures extraction accuracy per field,
expected-finding detection + false-positive blockers, appetite outcome and action
correctness, evidence completeness, audit completeness, per-scenario latency, and runs the
8 RBAC enforcement checks. Results are written to `eval-results.json` and reported in the
README without projection language.
