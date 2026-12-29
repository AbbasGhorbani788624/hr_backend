import assert from "node:assert/strict";
import test from "node:test";
import { createOpenAICompatibleAdapter } from "../src/modules/ai-core/provider-adapters/openai-compatible.js";
import {
  buildUserMessage,
  resolveGoalAiExtraRequestBody,
  resolveGoalAiMaxOutputTokens,
  serializeEvaluationGoalAiInputJson,
} from "../src/modules/evaluations/evaluation-goal-ai.service.js";
import { buildEvaluationGoalAiInputDto } from "../src/modules/evaluations/evaluation-goal-suggestion-context.service.js";

test("resolveGoalAiMaxOutputTokens defaults to 8192 and respects env cap", () => {
  assert.equal(resolveGoalAiMaxOutputTokens({}), 8192);
  assert.equal(
    resolveGoalAiMaxOutputTokens({ EVAL_GOAL_AI_MAX_OUTPUT_TOKENS: "12000" }),
    12000,
  );
  assert.equal(
    resolveGoalAiMaxOutputTokens({ EVAL_GOAL_AI_MAX_OUTPUT_TOKENS: "99999" }),
    16384,
  );
});

test("resolveGoalAiExtraRequestBody disables thinking by default", () => {
  assert.deepEqual(resolveGoalAiExtraRequestBody({}), {
    enable_thinking: false,
  });
  assert.equal(
    resolveGoalAiExtraRequestBody({ EVAL_GOAL_AI_DISABLE_THINKING: "0" }),
    undefined,
  );
});

test("serializeEvaluationGoalAiInputJson produces valid JSON", () => {
  const dto = buildEvaluationGoalAiInputDto({
    goalCount: 3,
    userPrompt: "راهنما",
    job: { title: "شغل", category: null, level: null, purpose: null, description: null, qualificationConditions: null },
  });
  const serialized = serializeEvaluationGoalAiInputJson(dto);
  const parsed = JSON.parse(serialized);
  assert.equal(parsed.goalCount, 3);
  assert.equal(parsed.userPrompt, "راهنما");
  assert.equal(parsed.job.title, "شغل");
});

test("buildUserMessage embeds parseable goal input JSON only", () => {
  const dto = buildEvaluationGoalAiInputDto({
    goalCount: 4,
    position: {
      parentPositionTitle: null,
      title: null,
      level: null,
      purpose: null,
      description: null,
    },
  });
  const message = buildUserMessage(dto);
  const jsonPart = message.slice(message.indexOf("{"));
  assert.doesNotThrow(() => JSON.parse(jsonPart));
});

test("goal suggest provider request includes enable_thinking false by default", () => {
  const adapter = createOpenAICompatibleAdapter({
    id: "test",
    defaultBaseURL: "https://example.com/v1",
    defaultModel: "test-model",
    keyEnv: "TEST_KEY",
    baseUrlEnv: "TEST_BASE",
    modelEnv: "TEST_MODEL",
  });
  const request = adapter.createRequest(
    { apiKey: "k", baseURL: "https://example.com/v1", model: "m" },
    {
      systemPrompt: "sys",
      messages: [{ role: "user", content: "hi" }],
      maxOutputTokens: 100,
      extraRequestBody: resolveGoalAiExtraRequestBody({}),
      structuredOutput: {
        name: "submit_evaluation_cycle_goals",
        description: "x",
        inputSchema: {
          type: "object",
          properties: { goals: { type: "array", minItems: 4, maxItems: 4 } },
        },
      },
    },
    { stream: false },
  );
  assert.equal(request.body.enable_thinking, false);
  assert.equal(request.body.stream, false);
  assert.equal(request.body.messages.length, 2);
});