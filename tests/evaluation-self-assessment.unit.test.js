import assert from "node:assert/strict";
import { test } from "node:test";
import {
  assertSnapshotIsSelfAssessment,
  validateSelfAssessmentResponses,
} from "../src/modules/evaluations/evaluation-self-assessment-response.validation.js";

const schema = {
  questions: [
    {
      id: "q1",
      questionType: "TEXT",
      prompt: "دستاورد",
      required: true,
      config: {},
    },
    {
      id: "q2",
      questionType: "YES_NO",
      prompt: "راضی؟",
      required: false,
      config: {},
    },
  ],
};

test("assertSnapshotIsSelfAssessment rejects FINAL_EVALUATION kind", () => {
  assert.throws(
    () =>
      assertSnapshotIsSelfAssessment({
        kind: "FINAL_EVALUATION",
        formSource: "AI_GENERATED",
      }),
    (error) => error.code === "INVALID_SNAPSHOT_KIND",
  );
});

test("validateSelfAssessmentResponses requires required text answer", () => {
  assert.throws(
    () => validateSelfAssessmentResponses(schema, { q2: true }),
    (error) => error.code === "SELF_ASSESSMENT_ANSWER_REQUIRED",
  );
});

test("validateSelfAssessmentResponses normalizes valid payload", () => {
  const out = validateSelfAssessmentResponses(schema, {
    q1: "  متن  ",
    q2: true,
  });
  assert.equal(out.q1, "متن");
  assert.equal(out.q2, true);
});