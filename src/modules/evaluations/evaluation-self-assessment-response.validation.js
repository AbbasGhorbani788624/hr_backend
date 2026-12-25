import { createError } from "../../errors/error.js";
import {
  getQuestionsFromFormSchema,
  validateFormSnapshotResponses,
} from "./evaluation-form-snapshot-response.validation.js";

export const getSelfAssessmentQuestionsFromSchema = (schema) =>
  getQuestionsFromFormSchema(schema, "SELF_ASSESSMENT_FORM_INVALID");

export const validateSelfAssessmentResponses = (schema, responsesInput) =>
  validateFormSnapshotResponses(schema, responsesInput, {
    requiredErrorCode: "SELF_ASSESSMENT_ANSWER_REQUIRED",
  });

export const assertSnapshotIsSelfAssessment = (snapshot) => {
  if (!snapshot || snapshot.kind !== "SELF_ASSESSMENT") {
    throw createError(
      "snapshot باید از نوع خودارزیابی باشد",
      422,
      "INVALID_SNAPSHOT_KIND",
    );
  }
  const allowedSources = new Set(["AI_GENERATED", "GOAL_DERIVED"]);
  if (!allowedSources.has(snapshot.formSource)) {
    throw createError(
      "منبع فرم خودارزیابی نامعتبر است",
      422,
      "INVALID_SNAPSHOT_SOURCE",
    );
  }
};