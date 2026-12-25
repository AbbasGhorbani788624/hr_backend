/**
 * Goal agreement — reject policy (API layer).
 *
 * History:
 * - `POST .../goals/reject` was wired to evaluatee-only flow (`rejectGoalsAsEvaluatee`).
 * - Evaluator, Company Admin, and other roles were never authorized (403 FORBIDDEN).
 *
 * Current product policy:
 * - No role may reject goals through the API.
 * - Evaluatee may only call goals/approve (final approval after evaluator + company admin).
 * - Routes remain registered and return 403 `GOAL_REJECT_NOT_ALLOWED`.
 * - Schema fields `evaluateeGoalsRejectedAt` / `evaluateeGoalsRejectionReason` are retained
 *   for legacy rows only; new rejects are not written.
 */
export const GOAL_REJECT_API_POLICY = {
  allowedRoles: [],
  httpStatus: 403,
  errorCode: "GOAL_REJECT_NOT_ALLOWED",
  routes: [
    "POST /evaluation-assignments/:assignmentId/goals/reject",
    "POST /evaluation-cycle-participants/:participantId/assignments/:assignmentId/goals/reject",
  ],
};