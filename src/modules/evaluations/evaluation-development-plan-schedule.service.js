import { runNarrativeGenerationForAssignment } from "./evaluation-development-plan.service.js";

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
    } catch {
      // best-effort background generation
    }
  });
};