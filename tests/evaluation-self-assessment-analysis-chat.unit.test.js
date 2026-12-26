import assert from "node:assert/strict";
import test from "node:test";
import { postSelfAssessmentAnalysisChatMessage } from "../src/modules/evaluations/evaluation-self-assessment-analysis-chat.service.js";

test("postSelfAssessmentAnalysisChatMessage upserts one row per selfAssessmentId", async () => {
  const store = new Map();
  let seq = 0;
  const prisma = {
    $transaction: async (fn) => fn(prisma),
    evaluationAssignmentAiMessage: {
      findFirst: async ({ where }) => {
        for (const row of store.values()) {
          if (where.selfAssessmentId && row.selfAssessmentId === where.selfAssessmentId) {
            return row;
          }
          if (where.companyId && row.companyId !== where.companyId) continue;
          if (where.evaluationAiRunId && row.evaluationAiRunId === where.evaluationAiRunId) {
            return row;
          }
        }
        return null;
      },
      findMany: async () => [],
      deleteMany: async () => ({ count: 0 }),
      update: async ({ where, data }) => {
        const row = store.get(where.id);
        Object.assign(row, data);
        return row;
      },
      create: async ({ data }) => {
        const id = data.id ?? `msg-${++seq}`;
        const row = { ...data, id };
        store.set(id, row);
        return row;
      },
    },
  };

  const base = {
    companyId: "c1",
    assignmentId: "a1",
    conversationId: "conv1",
    selfAssessmentId: "sa1",
    humanMessageId: null,
    evaluationAiRunId: "run-1",
    analysisOutput: {
      summary: "جمع‌بندی",
      strengths: ["نقطه قوت"],
      growthAreas: ["رشد"],
      goalAlignmentNotes: "هم‌راستایی",
    },
    formSchema: { questions: [] },
    responses: {},
  };

  const first = await postSelfAssessmentAnalysisChatMessage(prisma, base);
  const second = await postSelfAssessmentAnalysisChatMessage(prisma, {
    ...base,
    evaluationAiRunId: "run-2",
  });

  assert.equal(store.size, 1);
  assert.equal(first.id, second.id);
  assert.equal(second.evaluationAiRunId, "run-2");
});