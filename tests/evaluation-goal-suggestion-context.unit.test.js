import assert from "node:assert/strict";
import test from "node:test";
import {
  assertEvaluationGoalAiInputShape,
  buildEvaluationGoalAiInputDto,
  buildEvaluationGoalSuggestionContext,
  EVALUATION_GOAL_AI_COMPANY_KEYS,
  EVALUATION_GOAL_AI_DEPARTMENT_KEYS,
  EVALUATION_GOAL_AI_INPUT_KEYS,
  EVALUATION_GOAL_AI_JOB_KEYS,
  EVALUATION_GOAL_AI_POSITION_KEYS,
  emptyCompanySection,
  mapCompanyRowForGoalAi,
  mapDepartmentRowForGoalAi,
  mapJobRowForGoalAi,
  mapPositionRowForGoalAi,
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
  "education",
  "workExperience",
  "trainingAndCourses",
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

test("buildEvaluationGoalAiInputDto includes structured sections", () => {
  const dto = buildEvaluationGoalAiInputDto({
    goalCount: 3,
    userPrompt: "تمرکز بر جذب",
    job: mapJobRowForGoalAi({ title: "سرپرست منابع انسانی" }),
    position: mapPositionRowForGoalAi(
      { title: "سرپرست منابع انسانی" },
      "مدیر عامل",
    ),
    department: mapDepartmentRowForGoalAi({
      name: "منابع انسانی",
      parent: { name: "ستاد" },
      unitRole: "SUPPORT",
      mission: "مأموریت",
    }),
    company: mapCompanyRowForGoalAi({
      region: "IRAN",
      mission: "مأموریت شرکت",
    }),
    companyGoals: [{ title: "هدف شرکت", description: "توضیح" }],
  });
  assert.deepEqual(Object.keys(dto).sort(), [...EVALUATION_GOAL_AI_INPUT_KEYS].sort());
  assert.equal(dto.goalCount, 3);
  assert.equal(dto.job.title, "سرپرست منابع انسانی");
  assert.equal(dto.position.parentPositionTitle, "مدیر عامل");
  assert.equal(dto.department.name, "منابع انسانی");
  assert.equal(dto.company.mission, "مأموریت شرکت");
  assert.deepEqual(dto.companyGoals[0], {
    title: "هدف شرکت",
    description: "توضیح",
  });
  assertEvaluationGoalAiInputShape(dto);
});

test("structured sections expose all required field keys", () => {
  const dto = buildEvaluationGoalAiInputDto({ goalCount: 4 });
  assert.deepEqual(Object.keys(dto.department).sort(), [
    ...EVALUATION_GOAL_AI_DEPARTMENT_KEYS,
  ].sort());
  assert.deepEqual(Object.keys(dto.job).sort(), [...EVALUATION_GOAL_AI_JOB_KEYS].sort());
  assert.deepEqual(
    Object.keys(dto.position).sort(),
    [...EVALUATION_GOAL_AI_POSITION_KEYS].sort(),
  );
  assert.deepEqual(
    Object.keys(dto.company).sort(),
    [...EVALUATION_GOAL_AI_COMPANY_KEYS].sort(),
  );
  assert.ok(Array.isArray(dto.employee.education));
});

test("buildEvaluationGoalSuggestionContext loads full evaluatee and org context", async () => {
  let employeeWhere;
  let goalWhere;
  let departmentWhere;
  let jobWhere;
  let positionWhere;
  let relationWhere;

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
          degree: "BACHELOR",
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
    company: {
      findFirst: async ({ where }) => {
        assert.equal(where.id, "company-1");
        return {
          region: "IRAN",
          country: "Iran",
          province: "Tehran",
          strategicGoals: "رشد",
          mission: "مأموریت",
          vision: "چشم‌انداز",
          kpi: "KPI-1",
        };
      },
    },
    department: {
      findFirst: async ({ where }) => {
        departmentWhere = where;
        return {
          id: "dept-work-1",
          name: "منابع انسانی عملیاتی",
          unitRole: "OPERATIONAL",
          mission: "هدف واحد",
          process: "فرایند",
          description: "توضیح",
          supplementaryDescription: "شرح تکمیلی",
          parent: { name: "ستاد منابع انسانی" },
          organizationalLevel: { name: "رده A", rank: 2 },
        };
      },
    },
    job: {
      findFirst: async ({ where }) => {
        jobWhere = where;
        return {
          title: "کارشناس منابع انسانی",
          employmentCategory: "اداری",
          purpose: "هدف شغل",
          supplementaryDescription: "شرح شغل",
          qualificationConditions: "شرایط",
          jobFamily: { name: "HR" },
          jobLevel: { name: "کارشناسی", rank: 3 },
        };
      },
    },
    position: {
      findFirst: async ({ where }) => {
        positionWhere = where;
        return {
          title: "سرپرست منابع انسانی",
          purpose: "هدف پست",
          description: "شرح پست",
          managementLevel: "MIDDLE",
          positionType: "MANAGERIAL",
        };
      },
    },
    positionRelation: {
      findMany: async ({ where }) => {
        relationWhere = where;
        return [{ parentPosition: { title: "مدیر منابع انسانی" } }];
      },
    },
    entityProfile: {
      findMany: async ({ where }) => {
        const clauses = Array.isArray(where?.OR) ? where.OR : [where ?? {}];
        const profiles = [];
        for (const clause of clauses) {
          if (clause.scope === "COMPANY" && clause.companyId === "company-1") {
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
  assert.equal(departmentWhere.id, "dept-work-1");
  assert.equal(departmentWhere.companyId, "company-1");
  assert.equal(jobWhere.id, "job-1");
  assert.equal(positionWhere.id, "position-1");
  assert.equal(relationWhere.childPositionId, "position-1");
  assert.notEqual(departmentWhere.id, "dept-struct-1");

  assert.equal(context.goalCount, 3);
  assert.equal(context.userPrompt, "تمرکز بر جذب");
  assert.equal(context.employee.education.length, 1);
  assert.equal(context.department.name, "منابع انسانی عملیاتی");
  assert.equal(context.department.parentUnitName, "ستاد منابع انسانی");
  assert.equal(context.job.title, "کارشناس منابع انسانی");
  assert.equal(context.position.parentPositionTitle, "مدیر منابع انسانی");
  assert.equal(context.company.vision, "چشم‌انداز");
  assert.equal(context.companyGoals[0].title, "هدف شرکت");
  assert.equal(context.departmentGoals[0].title, "هدف واحد");
  assert.equal(context.companyGoals[0].kpi, undefined);

  for (const forbidden of FORBIDDEN_TOP_LEVEL_KEYS) {
    assert.equal(
      Object.prototype.hasOwnProperty.call(context, forbidden),
      false,
      `forbidden top-level key ${forbidden}`,
    );
  }
  for (const key of Object.keys(context)) {
    assert.equal(
      EVALUATION_GOAL_AI_INPUT_KEYS.includes(key),
      true,
      `unexpected top-level key ${key}`,
    );
  }
});

test("system prompt references structured context sections", () => {
  const system = buildSystemPrompt();
  assert.equal(system.includes("employee"), true);
  assert.equal(system.includes("department"), true);
  assert.equal(system.includes("companyGoals"), true);
  assert.equal(system.includes("organizationalContext"), false);
});

test("buildUserMessage JSON contains only whitelisted keys", () => {
  const sample = buildEvaluationGoalAiInputDto({
    goalCount: 4,
    userPrompt: "راهنما",
    job: mapJobRowForGoalAi({ title: "شغل" }),
    position: mapPositionRowForGoalAi({ title: "پست" }),
    company: emptyCompanySection(),
  });
  const userContent = buildUserMessage(sample);
  const jsonPart = userContent.slice(userContent.indexOf("{"));
  const parsed = JSON.parse(jsonPart);
  assertEvaluationGoalAiInputShape(parsed);
  for (const forbidden of FORBIDDEN_TOP_LEVEL_KEYS) {
    assert.equal(Object.prototype.hasOwnProperty.call(parsed, forbidden), false);
  }
});