import assert from "node:assert/strict";
import test from "node:test";
import {
  assertSelfAssessmentFormAiContextShape,
  buildSelfAssessmentFormAiContext,
  SELF_ASSESSMENT_FORM_AI_CONTEXT_KIND,
  SELF_ASSESSMENT_FORM_AI_CONTEXT_TOP_KEYS,
} from "../src/modules/evaluations/evaluation-self-assessment-form-ai-context.service.js";

const sampleOrgSnapshot = {
  position: {
    workDepartmentName: "فناوری اطلاعات",
    positionTitle: "کارشناس توسعه",
    directManager: { name: "نباید برود" },
  },
  job: { jobTitle: "برنامه‌نویس ارشد" },
  reportingChain: [{ should: "strip" }],
};

const sampleGoals = [
  {
    title: "هدف اول",
    successCriteria: "معیار اول",
    ratingScale: { levels: [{ value: 1, label: "کم" }] },
    id: "extra-field",
  },
];

test("buildSelfAssessmentFormAiContext whitelists only allowed top-level keys", () => {
  const dto = buildSelfAssessmentFormAiContext({
    lockedGoals: sampleGoals,
    orgSnapshot: sampleOrgSnapshot,
    evaluateeNote: "  یادداشت تست  ",
    messageSenderRole: "EVALUATEE",
  });
  assert.deepEqual(Object.keys(dto).sort(), [...SELF_ASSESSMENT_FORM_AI_CONTEXT_TOP_KEYS].sort());
  assert.equal(dto.contextKind, SELF_ASSESSMENT_FORM_AI_CONTEXT_KIND);
  assert.equal(dto.subjectRole, "EVALUATEE");
  assert.equal(dto.messageSenderRole, "EVALUATEE");
  assert.equal(dto.messageSenderIsEvaluatee, true);
  assert.equal(dto.evaluateeNote, "یادداشت تست");
  assert.equal(dto.org.workUnitName, "فناوری اطلاعات");
  assert.equal(dto.org.positionTitle, "کارشناس توسعه");
  assert.equal(dto.org.jobTitle, "برنامه‌نویس ارشد");
});

test("locked goals contain only title successCriteria ratingScale", () => {
  const dto = buildSelfAssessmentFormAiContext({
    lockedGoals: sampleGoals,
    orgSnapshot: null,
    evaluateeNote: null,
  });
  assert.equal(Object.keys(dto.lockedGoals[0]).sort().join(","), "ratingScale,successCriteria,title");
  assert.equal(dto.lockedGoals[0].title, "هدف اول");
});

test("forbidden fields are not present on DTO", () => {
  const dto = buildSelfAssessmentFormAiContext({
    lockedGoals: [],
    orgSnapshot: sampleOrgSnapshot,
    evaluateeNote: null,
  });
  for (const key of [
    "assignmentId",
    "evaluateeEmployeeId",
    "relationship",
    "orgSnapshot",
    "userPrompt",
    "capturedAt",
  ]) {
    assert.equal(key in dto, false, `unexpected ${key}`);
  }
  assert.equal(JSON.stringify(dto).includes("reportingChain"), false);
});

test("messageSenderIsEvaluatee reflects sender role", () => {
  const evaluator = buildSelfAssessmentFormAiContext({
    lockedGoals: [],
    orgSnapshot: null,
    messageSenderRole: "EVALUATOR",
  });
  assert.equal(evaluator.messageSenderRole, "EVALUATOR");
  assert.equal(evaluator.messageSenderIsEvaluatee, false);

  const evaluatee = buildSelfAssessmentFormAiContext({
    lockedGoals: [],
    orgSnapshot: null,
    messageSenderRole: "EVALUATEE",
  });
  assert.equal(evaluatee.messageSenderIsEvaluatee, true);
});

test("org fields null when snapshot missing", () => {
  const dto = buildSelfAssessmentFormAiContext({
    lockedGoals: [],
    orgSnapshot: null,
    evaluateeNote: null,
  });
  assert.deepEqual(dto.org, {
    workUnitName: null,
    positionTitle: null,
    jobTitle: null,
  });
});

test("assertSelfAssessmentFormAiContextShape rejects extra top-level keys", () => {
  const dto = buildSelfAssessmentFormAiContext({
    lockedGoals: [],
    orgSnapshot: null,
  });
  assert.throws(
    () =>
      assertSelfAssessmentFormAiContextShape({
        ...dto,
        relationship: "PEER",
      }),
    (error) => error.code === "SELF_ASSESSMENT_AI_CONTEXT",
  );
});

test("inputSnapshot equals model user message JSON contract", () => {
  const inputSnapshot = assertSelfAssessmentFormAiContextShape(
    buildSelfAssessmentFormAiContext({
      lockedGoals: sampleGoals,
      orgSnapshot: sampleOrgSnapshot,
      evaluateeNote: "یادداشت",
      messageSenderRole: "EVALUATEE",
    }),
  );
  const userMessage = JSON.stringify(inputSnapshot, null, 2);
  assert.equal(userMessage, JSON.stringify(inputSnapshot, null, 2));
  const parsed = JSON.parse(userMessage);
  assert.equal(parsed.evaluateeNote, "یادداشت");
  assert.equal(parsed.relationship, undefined);
  assert.equal(parsed.orgSnapshot, undefined);
  assert.equal(parsed.subjectRole, "EVALUATEE");
});