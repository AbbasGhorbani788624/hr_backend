import assert from "node:assert/strict";
import test from "node:test";
import {
  assertEvaluationGoalAiInputShape,
  buildEvaluationGoalAiInputDto,
  buildEvaluationGoalSuggestionContext,
  EVALUATION_GOAL_AI_INPUT_KEYS,
  pruneEmptyContext,
} from "../src/modules/evaluations/evaluation-goal-suggestion-context.service.js";
import {
  buildSystemPrompt,
  buildUserMessage,
} from "../src/modules/evaluations/evaluation-goal-ai.service.js";

const FORBIDDEN_TOP_LEVEL_KEYS = [
  "meta",
  "assignmentId",
  "companyId",
  "organizationalContext",
  "positionContext",
  "jobContext",
  "historicalOrgSnapshotAtAssignment",
  "personalProfile",
  "evaluateeName",
  "evaluateeEmployeeId",
];

function collectAllKeys(value, keys = new Set()) {
  if (value == null || typeof value !== "object") {
    return keys;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      collectAllKeys(item, keys);
    }
    return keys;
  }
  for (const [key, nested] of Object.entries(value)) {
    keys.add(key);
    collectAllKeys(nested, keys);
  }
  return keys;
}

test("pruneEmptyContext removes empty branches", () => {
  const pruned = pruneEmptyContext({
    a: "",
    b: null,
    c: [],
    d: { nested: "  " },
    e: { keep: "value", drop: [] },
    f: 2,
  });
  assert.deepEqual(pruned, {
    e: { keep: "value" },
    f: 2,
  });
});

test("buildEvaluationGoalAiInputDto whitelists only allowed top-level keys", () => {
  const dto = buildEvaluationGoalAiInputDto({
    jobTitle: "سرپرست منابع انسانی",
    positionTitle: "سرپرست منابع انسانی",
    userPrompt: "تمرکز بر جذب",
    goalCount: 3,
    companyGoals: [{ title: "هدف شرکت", description: "توضیح" }],
  });
  assert.deepEqual(Object.keys(dto).sort(), [
    "companyGoals",
    "goalCount",
    "job",
    "position",
    "userPrompt",
  ]);
  assert.equal(dto.goalCount, 3);
  assert.equal(dto.job.title, "سرپرست منابع انسانی");
  assert.equal(dto.position.title, "سرپرست منابع انسانی");
  assert.deepEqual(dto.companyGoals[0], {
    title: "هدف شرکت",
    description: "توضیح",
  });
  assertEvaluationGoalAiInputShape(dto);
});

test("buildEvaluationGoalSuggestionContext loads employee history and titles only", async () => {
  let employeeWhere;
  let goalWhere;
  const prisma = {
    employee: {
      findFirst: async ({ where }) => {
        employeeWhere = where;
        return { id: "emp-1" };
      },
    },
    employeeEducation: {
      findMany: async () => [
        {
          degree: "کارشناسی",
          fieldOfStudy: "مدیریت",
          institution: "دانشگاه",
          country: "IR",
          startDate: new Date("2015-01-01"),
          endDate: new Date("2019-01-01"),
          grade: null,
          description: null,
        },
      ],
    },
    employeeExperience: { findMany: async () => [] },
    employeeTraining: { findMany: async () => [] },
    employeePositionAssignment: {
      findMany: async () => [
        {
          id: "pos-asg-1",
          positionId: "position-1",
          workDepartmentId: "dept-work-1",
          assignmentType: "PRIMARY",
          startDate: new Date("2025-01-01"),
          endDate: null,
          deletedAt: null,
          status: "ACTIVE",
          isPrimary: true,
          position: {
            id: "position-1",
            departmentId: "dept-struct-1",
            title: "سرپرست منابع انسانی",
            positionCode: "HR-LEAD",
          },
        },
      ],
    },
    employeeJobAssignment: {
      findMany: async () => [
        {
          id: "job-asg-1",
          jobId: "job-1",
          startDate: new Date("2025-01-01"),
          endDate: null,
          status: "ACTIVE",
          isPrimary: true,
          job: { id: "job-1", code: "J1", title: "سرپرست منابع انسانی" },
        },
      ],
    },
    entityProfile: {
      findMany: async ({ where }) => {
        const clauses = Array.isArray(where?.OR) ? where.OR : [where ?? {}];
        const profiles = [];
        for (const clause of clauses) {
          if (
            clause.scope === "COMPANY" &&
            clause.companyId === "company-1"
          ) {
            profiles.push({
              id: "profile-company",
              version: 1,
              scope: "COMPANY",
              contentSource: "MANAGER",
              status: "ACTIVE",
              companyId: "company-1",
              departmentId: null,
              positionId: null,
              jobId: null,
              employeeId: null,
              effectiveFrom: new Date("2020-01-01"),
              effectiveTo: null,
              activatedAt: new Date("2020-01-01"),
            });
          }
          if (
            clause.scope === "DEPARTMENT" &&
            clause.departmentId === "dept-work-1"
          ) {
            profiles.push({
              id: "profile-dept",
              version: 1,
              scope: "DEPARTMENT",
              contentSource: "MANAGER",
              status: "ACTIVE",
              companyId: "company-1",
              departmentId: "dept-work-1",
              positionId: null,
              jobId: null,
              employeeId: null,
              effectiveFrom: new Date("2020-01-01"),
              effectiveTo: null,
              activatedAt: new Date("2020-01-01"),
            });
          }
        }
        return profiles;
      },
    },
    performanceGoalDefinition: {
      findMany: async ({ where }) => {
        goalWhere = where;
        return [
          {
            id: "g-company",
            title: "هدف شرکت",
            description: "شرکت",
            profile: {
              scope: "COMPANY",
              companyId: "company-1",
              status: "ACTIVE",
              departmentId: null,
            },
          },
          {
            id: "g-dept",
            title: "هدف واحد",
            description: "واحد",
            profile: {
              scope: "DEPARTMENT",
              companyId: "company-1",
              status: "ACTIVE",
              departmentId: "dept-work-1",
            },
          },
        ];
      },
    },
  };

  const context = await buildEvaluationGoalSuggestionContext(prisma, {
    companyId: "company-1",
    assignment: {
      id: "assignment-1",
      companyId: "company-1",
      evaluateeEmployeeId: "emp-1",
      orgSnapshot: { employeeId: "emp-1", secret: "must not leak" },
      cycle: { name: "دوره" },
    },
    userPrompt: "  تمرکز بر جذب  ",
    goalCount: 3,
  });

  assert.deepEqual(employeeWhere, { id: "emp-1", companyId: "company-1" });
  assert.equal(goalWhere.companyId, "company-1");
  assert.equal(context.goalCount, 3);
  assert.equal(context.userPrompt, "تمرکز بر جذب");
  assert.equal(context.education.length, 1);
  assert.equal(context.job.title, "سرپرست منابع انسانی");
  assert.equal(context.position.title, "سرپرست منابع انسانی");
  assert.equal(context.companyGoals[0].title, "هدف شرکت");
  assert.equal(context.departmentGoals[0].title, "هدف واحد");
  assert.equal(context.companyGoals[0].kpi, undefined);
  assert.equal(context.departmentGoals[0].weight, undefined);

  const allKeys = collectAllKeys(context);
  for (const forbidden of FORBIDDEN_TOP_LEVEL_KEYS) {
    assert.equal(allKeys.has(forbidden), false, `forbidden key ${forbidden}`);
  }
  for (const key of Object.keys(context)) {
    assert.equal(
      EVALUATION_GOAL_AI_INPUT_KEYS.includes(key),
      true,
      `unexpected top-level key ${key}`,
    );
  }
});

test("system and user messages must not reference removed context fields", () => {
  const system = buildSystemPrompt();
  assert.equal(system.includes("positionContext"), false);
  assert.equal(system.includes("organizationalContext"), false);
  assert.equal(system.includes("historicalOrgSnapshot"), false);
  assert.equal(system.includes("companyGoals"), true);
  assert.equal(system.includes("departmentGoals"), true);
});

test("buildUserMessage JSON contains only whitelisted keys", () => {
  const sample = buildEvaluationGoalAiInputDto({
    goalCount: 4,
    userPrompt: "راهنما",
    jobTitle: "شغل",
    positionTitle: "پست",
  });
  const userContent = buildUserMessage(sample);
  const jsonPart = userContent.slice(userContent.indexOf("{"));
  const parsed = JSON.parse(jsonPart);
  assertEvaluationGoalAiInputShape(parsed);
  for (const forbidden of FORBIDDEN_TOP_LEVEL_KEYS) {
    assert.equal(Object.prototype.hasOwnProperty.call(parsed, forbidden), false);
  }
});