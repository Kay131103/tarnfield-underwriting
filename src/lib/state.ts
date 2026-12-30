/**
 * Submission workflow state machine (client addendum §9).
 * Transitions are enforced in the backend — the UI cannot move a submission
 * into a final state, and no agent can either.
 */

export const STATES = [
  "RECEIVED",
  "PROCESSING",
  "PROCESSING_FAILED",
  "NEEDS_ASSISTANT_REVIEW",
  "AWAITING_BROKER_APPROVAL",
  "AWAITING_BROKER_RESPONSE",
  "REPROCESSING",
  "READY_FOR_UNDERWRITING",
  "IN_UNDERWRITER_REVIEW",
  "REFERRED",
  "QUOTE_APPROVED",
  "DECLINED",
] as const;

export type SubmissionState = (typeof STATES)[number];

/** Valid transitions. Anything not listed is rejected by the backend. */
const TRANSITIONS: Record<SubmissionState, SubmissionState[]> = {
  RECEIVED: ["PROCESSING", "PROCESSING_FAILED"],
  PROCESSING: ["NEEDS_ASSISTANT_REVIEW", "AWAITING_BROKER_APPROVAL", "READY_FOR_UNDERWRITING", "PROCESSING_FAILED", "REPROCESSING", "IN_UNDERWRITER_REVIEW"],
  PROCESSING_FAILED: ["PROCESSING", "NEEDS_ASSISTANT_REVIEW"],
  NEEDS_ASSISTANT_REVIEW: ["PROCESSING", "AWAITING_BROKER_APPROVAL", "REPROCESSING", "READY_FOR_UNDERWRITING"],
  AWAITING_BROKER_APPROVAL: ["AWAITING_BROKER_RESPONSE", "NEEDS_ASSISTANT_REVIEW", "PROCESSING"],
  AWAITING_BROKER_RESPONSE: ["REPROCESSING", "NEEDS_ASSISTANT_REVIEW", "PROCESSING", "READY_FOR_UNDERWRITING"],
  REPROCESSING: ["PROCESSING", "READY_FOR_UNDERWRITING", "PROCESSING_FAILED", "AWAITING_BROKER_RESPONSE"],
  READY_FOR_UNDERWRITING: ["IN_UNDERWRITER_REVIEW", "QUOTE_APPROVED", "DECLINED", "REFERRED", "READY_FOR_UNDERWRITING"],
  IN_UNDERWRITER_REVIEW: ["QUOTE_APPROVED", "DECLINED", "REFERRED", "READY_FOR_UNDERWRITING", "AWAITING_BROKER_APPROVAL", "NEEDS_ASSISTANT_REVIEW"],
  REFERRED: ["IN_UNDERWRITER_REVIEW", "QUOTE_APPROVED", "DECLINED", "REFERRED"], // higher-authority review may follow a referral
  QUOTE_APPROVED: [], // final
  DECLINED: [], // final
};

export function canTransition(from: SubmissionState, to: SubmissionState): boolean {
  return (TRANSITIONS[from] ?? []).includes(to);
}

export function assertTransition(from: SubmissionState, to: SubmissionState): void {
  if (!canTransition(from, to)) {
    throw Object.assign(new Error(`Invalid state transition ${from} → ${to}`), { code: "INVALID_TRANSITION" });
  }
}

/** Which states are human decisions (never reachable by agents). */
export const DECISION_STATES: SubmissionState[] = ["QUOTE_APPROVED", "DECLINED", "REFERRED"];
