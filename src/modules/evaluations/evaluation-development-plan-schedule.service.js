import { backgroundLogger } from "../../logging/background-logger.js";
import { runNarrativeGenerationForAssignment } from "./evaluation-development-plan.service.js";
import { logDevelopmentPlanOperationFailure } from "./evaluation-development-plan-failure.js";

/** پس از درخواست ارزیابی‌شونده — narrative در پس‌زمینه. */
export const scheduleDevelopmentPlanNarrativeAfterRequest = (
  prisma,
  { companyId, assignmentId, userId, env, fetchImpl },
) => {
  setImmediate(async () => {
    try {
      await runNarrativeGenerationForAssignment(prisma, {
        companyId,
        assignmentId,
        userId,
        env,
        fetchImpl,
      });
    } catch (error) {
      logDevelopmentPlanOperationFailure(
        backgroundLogger,
        {
          operation: "development_plan_narrative_background_job",
          companyId,
          assignmentId,
          userId,
        },
        error,
      );
    }
  });
};