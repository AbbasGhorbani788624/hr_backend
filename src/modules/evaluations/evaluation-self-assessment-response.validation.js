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
  if (snapshot.formSource !== "AI_GENERATED") {
    throw createError(
      "فرم خودارزیابی باید AI_GENERATED باشد",
      422,
      "INVALID_SNAPSHOT_SOURCE",
    );
  }
};