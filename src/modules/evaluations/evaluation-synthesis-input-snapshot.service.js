import { buildEvaluationAnalysisInputSnapshot } from "./evaluation-analysis-context.service.js";
import { buildSynthesisUserPayload } from "./evaluation-synthesis-user-payload.service.js";

/**
 * @returns audit snapshot plus compact synthesisUserPayload for the model (all relationships).
 */
export const prepareSynthesisInputSnapshot = async (
  prisma,
  { companyId, assignmentId },
) => {
  const audit = await buildEvaluationAnalysisInputSnapshot(prisma, {
    companyId,
    assignmentId,
  });

  const synthesisUserPayload = await buildSynthesisUserPayload(prisma, {
    companyId,
    assignmentId,
  });

  return {
    audit,
    synthesisUserPayload,
  };
};

export const synthesisAuditCapturedAt = (inputSnapshot) =>
  inputSnapshot?.audit?.capturedAt ?? inputSnapshot?.capturedAt ?? null;