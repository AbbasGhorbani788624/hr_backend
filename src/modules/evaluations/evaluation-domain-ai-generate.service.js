import { generateDomainStructuredOutput } from "../ai-core/domain-structured-generate.service.js";
import { mapEvaluationProviderError } from "./evaluation-ai-provider-errors.js";
import {
  evaluationAiRunFailureMessage,
  markEvaluationAiRunFailed,
} from "./evaluation-ai-run.helpers.js";

/**
 * Evaluation wrapper: domain structured JSON + shared provider path + optional aiRun failure.
 */
export const generateEvaluationDomainStructuredOutput = async ({
  prisma,
  aiRunId,
  errorProfile,
  onProviderError,
  ...generateParams
}) => {
  try {
    return await generateDomainStructuredOutput(generateParams);
  } catch (error) {
    if (aiRunId && prisma) {
      if (typeof onProviderError === "function") {
        await onProviderError(error);
      } else {
        await markEvaluationAiRunFailed(prisma, aiRunId, error);
      }
    }
    throw mapEvaluationProviderError(error, errorProfile);
  }
};

export { evaluationAiRunFailureMessage, markEvaluationAiRunFailed };