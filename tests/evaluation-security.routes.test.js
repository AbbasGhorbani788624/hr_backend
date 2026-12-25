import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { assertAssignmentDuringPhaseOpen } from "../src/modules/evaluations/evaluation-during-phase.js";
import {
  ASSIGNMENT_A1,
  ASSIGNMENT_A2,
  COMPANY_A,
  COMPANY_B,
  CYCLE_A,
  EVALUATOR_A1,
  buildEvaluationSecurityApp,
  injectEval,
  seedDefaultCompanies,
} from "./evaluation-security.harness.js";

let app;
let state;

beforeEach(async () => {
  state = {
    companyAdmins: new Set(),
    tenantUsers: new Set(),
    hrDelegates: new Set(),
    usersById: new Map(),
    assignments: new Map(),
    cycles: new Map(),
  };
  seedDefaultCompanies(state);
  app = await buildEvaluationSecurityApp(state);
});

afterEach(async () => {
  await app?.close();
});

test("unauthenticated request to protected evaluation route returns 401", async () => {
  const { response } = await injectEval(app, {
    userId: null,
    companyId: COMPANY_A,
    method: "GET",
    url: `/api/companies/${COMPANY_A}/evaluation-cycles`,
  });
  assert.equal(response.statusCode, 401);
});

test("company admin A can list cycles in company A", async () => {
  const { response } = await injectEval(app, {
    userId: "admin-a",
    companyId: COMPANY_A,
    method: "GET",
    url: `/api/companies/${COMPANY_A}/evaluation-cycles`,
  });
  assert.equal(response.statusCode, 200);
});

test("legacy cycle statuses are rejected by filters and update payloads", async () => {
  for (const status of ["SCHEDULED", "CANCELLED"]) {
    const { response } = await injectEval(app, {
      userId: "admin-a",
      companyId: COMPANY_A,
      method: "GET",
      url: `/api/companies/${COMPANY_A}/evaluation-cycles?status=${status}`,
    });
    assert.equal(response.statusCode, 400);
  }

  const { response } = await injectEval(app, {
    userId: "admin-a",
    companyId: COMPANY_A,
    method: "PATCH",
    url: `/api/companies/${COMPANY_A}/evaluation-cycles/${CYCLE_A}`,
    payload: { status: "SCHEDULED" },
  });
  assert.equal(response.statusCode, 422);
});

test("company admin A cannot manage company B evaluations", async () => {
  const { response } = await injectEval(app, {
    userId: "admin-a",
    companyId: COMPANY_B,
    method: "POST",
    url: `/api/companies/${COMPANY_B}/evaluation-cycles`,
    payload: {
      name: "Cycle",
      startDate: "2026-06-01",
      endDate: "2026-06-30",
      initialEndsAt: "2026-06-07T00:00:00.000Z",
      duringEndsAt: "2026-06-15T00:00:00.000Z",
      finalEndsAt: "2026-06-29T00:00:00.000Z",
    },
  });
  assert.equal(response.statusCode, 403);
});

test("HR delegate with evaluation permissions cannot create cycles", async () => {
  const { response } = await injectEval(app, {
    userId: "hr-delegate-a",
    companyId: COMPANY_A,
    method: "POST",
    url: `/api/companies/${COMPANY_A}/evaluation-cycles`,
    payload: {
      name: "Cycle",
      startDate: "2026-06-01",
      endDate: "2026-06-30",
      initialEndsAt: "2026-06-07T00:00:00.000Z",
      duringEndsAt: "2026-06-15T00:00:00.000Z",
      finalEndsAt: "2026-06-29T00:00:00.000Z",
    },
  });
  assert.equal(response.statusCode, 403);
  assert.equal(response.json().code, "FORBIDDEN");
});

test("ordinary employee cannot start evaluation (create cycle)", async () => {
  const { response } = await injectEval(app, {
    userId: "employee-a",
    companyId: COMPANY_A,
    method: "POST",
    url: `/api/companies/${COMPANY_A}/evaluation-cycles`,
    payload: {
      name: "Cycle",
      startDate: "2026-06-01",
      endDate: "2026-06-30",
      initialEndsAt: "2026-06-07T00:00:00.000Z",
      duringEndsAt: "2026-06-15T00:00:00.000Z",
      finalEndsAt: "2026-06-29T00:00:00.000Z",
    },
  });
  assert.equal(response.statusCode, 403);
});

test("HR delegate cannot list all cycle assignments", async () => {
  const { response } = await injectEval(app, {
    userId: "hr-delegate-a",
    companyId: COMPANY_A,
    method: "GET",
    url: `/api/companies/${COMPANY_A}/evaluation-cycles/${CYCLE_A}/assignments`,
  });
  assert.equal(response.statusCode, 403);
});

test("company admin A can list all cycle assignments", async () => {
  const { response } = await injectEval(app, {
    userId: "admin-a",
    companyId: COMPANY_A,
    method: "GET",
    url: `/api/companies/${COMPANY_A}/evaluation-cycles/${CYCLE_A}/assignments`,
  });
  assert.equal(response.statusCode, 200);
});

test("HR delegate cannot read assignment they are not party to", async () => {
  const { response } = await injectEval(app, {
    userId: "hr-delegate-a",
    companyId: COMPANY_A,
    method: "GET",
    url: `/api/companies/${COMPANY_A}/evaluation-assignments/${ASSIGNMENT_A1}`,
  });
  assert.equal(response.statusCode, 403);
});

test("evaluator can read own assignment", async () => {
  state.assignments.set(ASSIGNMENT_A1, {
    ...state.assignments.get(ASSIGNMENT_A1),
    evaluatee: null,
    evaluatorEmployee: null,
    phases: [],
    cycle: state.cycles.get(CYCLE_A),
  });

  const { response } = await injectEval(app, {
    userId: "evaluator-a1",
    companyId: COMPANY_A,
    method: "GET",
    url: `/api/companies/${COMPANY_A}/evaluation-assignments/${ASSIGNMENT_A1}`,
  });
  assert.equal(response.statusCode, 200);
});

test("evaluator cannot read another evaluator assignment", async () => {
  const { response } = await injectEval(app, {
    userId: "evaluator-a2",
    companyId: COMPANY_A,
    method: "GET",
    url: `/api/companies/${COMPANY_A}/evaluation-assignments/${ASSIGNMENT_A1}`,
  });
  assert.equal(response.statusCode, 403);
});

test("evaluatee cannot read peer assignment where they are not party", async () => {
  const { response } = await injectEval(app, {
    userId: "evaluatee-a1",
    companyId: COMPANY_A,
    method: "GET",
    url: `/api/companies/${COMPANY_A}/evaluation-assignments/${ASSIGNMENT_A2}`,
  });
  assert.equal(response.statusCode, 403);
});

test("forged company id with valid assignment id returns not found", async () => {
  const { response } = await injectEval(app, {
    userId: "evaluator-a1",
    companyId: COMPANY_B,
    method: "GET",
    url: `/api/companies/${COMPANY_B}/evaluation-assignments/${ASSIGNMENT_A1}`,
  });
  assert.equal(response.statusCode, 403);
});

test("tenant member of company B cannot access company A evaluation routes", async () => {
  state.tenantUsers.add(`employee-b:${COMPANY_B}`);
  const { response } = await injectEval(app, {
    userId: "employee-b",
    companyId: COMPANY_A,
    method: "GET",
    url: `/api/companies/${COMPANY_A}/evaluation-cycles`,
  });
  assert.equal(response.statusCode, 403);
});

test("company admin can read any assignment in company", async () => {
  const { response } = await injectEval(app, {
    userId: "admin-a",
    companyId: COMPANY_A,
    method: "GET",
    url: `/api/companies/${COMPANY_A}/evaluation-assignments/${ASSIGNMENT_A1}`,
  });
  assert.equal(response.statusCode, 200);
});

test("evaluatee cannot read evaluation analysis", async () => {
  const { response } = await injectEval(app, {
    userId: "evaluatee-a1",
    companyId: COMPANY_A,
    method: "GET",
    url: `/api/companies/${COMPANY_A}/evaluation-assignments/${ASSIGNMENT_A1}/analysis`,
  });
  assert.equal(response.statusCode, 403);
});

test("evaluator cannot read analysis for another evaluators assignment", async () => {
  const { response } = await injectEval(app, {
    userId: "evaluator-a2",
    companyId: COMPANY_A,
    method: "GET",
    url: `/api/companies/${COMPANY_A}/evaluation-assignments/${ASSIGNMENT_A1}/analysis`,
  });
  assert.equal(response.statusCode, 403);
});

test("evaluatee cannot run analysis pipeline", async () => {
  const { response } = await injectEval(app, {
    userId: "evaluatee-a1",
    companyId: COMPANY_A,
    method: "POST",
    url: `/api/companies/${COMPANY_A}/evaluation-assignments/${ASSIGNMENT_A1}/analysis/run`,
    payload: {},
  });
  assert.equal(response.statusCode, 403);
});

test("evaluator cannot run analysis for another evaluators assignment", async () => {
  const { response } = await injectEval(app, {
    userId: "evaluator-a2",
    companyId: COMPANY_A,
    method: "POST",
    url: `/api/companies/${COMPANY_A}/evaluation-assignments/${ASSIGNMENT_A1}/analysis/run`,
    payload: {},
  });
  assert.equal(response.statusCode, 403);
});

test("manual phase schedule HTTP endpoints are not exposed", async () => {
  const urls = [
    `/api/companies/${COMPANY_A}/evaluation/process-phase-schedule`,
    `/api/companies/${COMPANY_A}/evaluation/process-initial-phase-expirations`,
    `/api/companies/${COMPANY_A}/evaluation/process-during-phase-expirations`,
    `/api/companies/${COMPANY_A}/evaluation/process-final-phase-expirations`,
  ];
  for (const url of urls) {
    const { response } = await injectEval(app, {
      userId: "admin-a",
      companyId: COMPANY_A,
      method: "POST",
      url,
      payload: { asOf: "2026-06-15T12:00:00.000Z" },
    });
    assert.equal(response.statusCode, 404, url);
  }
});

test("evaluator cannot manage evaluation templates", async () => {
  const { response } = await injectEval(app, {
    userId: "evaluator-a1",
    companyId: COMPANY_A,
    method: "GET",
    url: `/api/companies/${COMPANY_A}/evaluation-form-templates`,
  });
  assert.equal(response.statusCode, 403);
});

test("evaluator cannot suggest goals on another evaluators assignment", async () => {
  const { response } = await injectEval(app, {
    userId: "evaluator-a2",
    companyId: COMPANY_A,
    method: "POST",
    url: `/api/companies/${COMPANY_A}/evaluation-assignments/${ASSIGNMENT_A1}/goals/suggest-ai`,
    payload: { userPrompt: "اهداف", goalCount: 3 },
  });
  assert.equal(response.statusCode, 403);
  assert.equal(response.json().code, "EVALUATOR_REQUIRED");
});

test("company admin cannot suggest goals with AI when not assignment evaluator", async () => {
  const { response } = await injectEval(app, {
    userId: "admin-a",
    companyId: COMPANY_A,
    method: "POST",
    url: `/api/companies/${COMPANY_A}/evaluation-assignments/${ASSIGNMENT_A1}/goals/suggest-ai`,
    payload: { userPrompt: "اهداف", goalCount: 3 },
  });
  assert.equal(response.statusCode, 403);
  assert.equal(response.json().code, "EVALUATOR_REQUIRED");
});

test("evaluatee cannot reject goals via API", async () => {
  const { response } = await injectEval(app, {
    userId: "evaluatee-a1",
    companyId: COMPANY_A,
    method: "POST",
    url: `/api/companies/${COMPANY_A}/evaluation-assignments/${ASSIGNMENT_A1}/goals/reject`,
    payload: { reason: "test" },
  });
  assert.equal(response.statusCode, 403);
  assert.equal(response.json().code, "GOAL_REJECT_NOT_ALLOWED");
});

test("company admin cannot reject goals via API", async () => {
  const { response } = await injectEval(app, {
    userId: "admin-a",
    companyId: COMPANY_A,
    method: "POST",
    url: `/api/companies/${COMPANY_A}/evaluation-assignments/${ASSIGNMENT_A1}/goals/reject`,
    payload: {},
  });
  assert.equal(response.statusCode, 403);
  assert.equal(response.json().code, "GOAL_REJECT_NOT_ALLOWED");
});

test("evaluator cannot reject goals via API", async () => {
  const { response } = await injectEval(app, {
    userId: "evaluator-a1",
    companyId: COMPANY_A,
    method: "POST",
    url: `/api/companies/${COMPANY_A}/evaluation-assignments/${ASSIGNMENT_A1}/goals/reject`,
    payload: { reason: "test" },
  });
  assert.equal(response.statusCode, 403);
  assert.equal(response.json().code, "GOAL_REJECT_NOT_ALLOWED");
});

test("company admin can list assignment ai conversation messages", async () => {
  const { response } = await injectEval(app, {
    userId: "admin-a",
    companyId: COMPANY_A,
    method: "GET",
    url: `/api/companies/${COMPANY_A}/evaluation-assignments/${ASSIGNMENT_A1}/ai-conversation/messages`,
  });
  assert.equal(response.statusCode, 200);
});

test("evaluatee can list own assignment ai conversation messages", async () => {
  const { response } = await injectEval(app, {
    userId: "evaluatee-a1",
    companyId: COMPANY_A,
    method: "GET",
    url: `/api/companies/${COMPANY_A}/evaluation-assignments/${ASSIGNMENT_A1}/ai-conversation/messages`,
  });
  assert.equal(response.statusCode, 200);
  assert.equal(response.json().success, true);
});

test("evaluatee cannot list peer assignment ai conversation messages", async () => {
  const { response } = await injectEval(app, {
    userId: "evaluatee-a1",
    companyId: COMPANY_A,
    method: "GET",
    url: `/api/companies/${COMPANY_A}/evaluation-assignments/${ASSIGNMENT_A2}/ai-conversation/messages`,
  });
  assert.equal(response.statusCode, 403);
});

test("company admin cannot post in assignment ai chat", async () => {
  const { response } = await injectEval(app, {
    userId: "admin-a",
    companyId: COMPANY_A,
    method: "POST",
    url: `/api/companies/${COMPANY_A}/evaluation-assignments/${ASSIGNMENT_A1}/ai-conversation/messages`,
    payload: { content: "سلام" },
  });
  assert.equal(response.statusCode, 403);
  assert.equal(response.json().code, "FORBIDDEN");
});

test("post assignment ai message ignores forged senderRole in body", async () => {
  const { response } = await injectEval(app, {
    userId: "evaluatee-a1",
    companyId: COMPANY_A,
    method: "POST",
    url: `/api/companies/${COMPANY_A}/evaluation-assignments/${ASSIGNMENT_A1}/ai-conversation/messages`,
    payload: { content: "سلام", senderRole: "EVALUATOR" },
  });
  assert.equal(response.statusCode, 201);
  const human = response.json().data?.humanMessage;
  assert.equal(human?.senderRole, "EVALUATEE");
  const storedHuman = (state.aiMessages ?? []).find(
    (row) => row.senderRole !== "AI" && row.content === "سلام",
  );
  assert.equal(storedHuman?.senderRole, "EVALUATEE");
});

test("during phase interaction blocked when DURING phase is closed", () => {
  const assignment = {
    status: "ACTIVE",
    currentPhase: "DURING",
    phases: [
      {
        phase: "DURING",
        status: "OPEN",
        closesAt: new Date("2020-01-01T00:00:00.000Z"),
      },
    ],
  };
  assert.throws(
    () => assertAssignmentDuringPhaseOpen(assignment, new Date("2026-01-02T00:00:00.000Z")),
    (error) => error.code === "DURING_PHASE_CLOSED",
  );
});