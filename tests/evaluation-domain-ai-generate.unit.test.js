import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { generateEvaluationDomainStructuredOutput } from "../src/modules/evaluations/evaluation-domain-ai-generate.service.js";

describe("generateEvaluationDomainStructuredOutput", () => {
  it("marks EvaluationAiRun failed on provider configuration error", async () => {
    const updates = [];
    const prisma = {
      evaluationAiRun: {
        update: async ({ data }) => {
          updates.push(data);
        },
      },
    };

    await assert.rejects(
      () =>
        generateEvaluationDomainStructuredOutput({
          prisma,
          aiRunId: "run-test",
          errorProfile: "selfAssessmentForm",
          env: {},
          systemPrompt: "sys",
          messages: [{ role: "user", content: "hi" }],
          structuredOutput: {
            name: "submit_self_assessment_form",
            description: "test",
            inputSchema: { type: "object" },
          },
          timeoutMs: 1000,
        }),
      (error) => error?.code === "AI_SERVICE_NOT_CONFIGURED",
    );

    assert.equal(updates.length, 1);
    assert.equal(updates[0].status, "FAILED");
    assert.ok(typeof updates[0].error === "string");
  });
});