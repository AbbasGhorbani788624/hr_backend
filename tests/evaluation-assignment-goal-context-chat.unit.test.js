import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  isExemptFromGoalContextChat,
  isGoalAnchoredChatPhase,
  parseGoalChatContextInput,
} from "../src/modules/evaluations/evaluation-assignment-goal-context-chat.service.js";
import { SELF_ASSESSMENT_FORM_REQUEST_PREFIX } from "../src/modules/evaluations/evaluation-assignment-ai-conversation.service.js";

describe("evaluation assignment goal context chat", () => {
  it("detects INITIAL and DURING as goal-anchored phases", () => {
    assert.equal(
      isGoalAnchoredChatPhase({ status: "ACTIVE", currentPhase: "INITIAL" }),
      true,
    );
    assert.equal(
      isGoalAnchoredChatPhase({ status: "ACTIVE", currentPhase: "DURING" }),
      true,
    );
    assert.equal(
      isGoalAnchoredChatPhase({ status: "ACTIVE", currentPhase: "FINAL" }),
      false,
    );
  });

  it("exempts form requests and form responses from goal context", () => {
    assert.equal(
      isExemptFromGoalContextChat({
        content: `${SELF_ASSESSMENT_FORM_REQUEST_PREFIX} please`,
      }),
      true,
    );
    assert.equal(
      isExemptFromGoalContextChat({
        content: "پاسخ‌های فرم «خودارزیابی»",
      }),
      true,
    );
    assert.equal(
      isExemptFromGoalContextChat({
        content: "سلام",
        replyToAiMessageId: "ai-msg-1",
      }),
      true,
    );
    assert.equal(isExemptFromGoalContextChat({ content: "سلام" }), false);
  });

  it("parses goal chat context payload", () => {
    assert.deepEqual(
      parseGoalChatContextInput({
        goalId: "00000000-0000-4000-8000-000000000001",
        criterionKind: "SUCCESS",
      }),
      {
        goalId: "00000000-0000-4000-8000-000000000001",
        criterionKind: "SUCCESS",
        levelScore: null,
      },
    );
    assert.deepEqual(
      parseGoalChatContextInput({
        goalId: "00000000-0000-4000-8000-000000000001",
        criterionKind: "LEVEL",
        levelScore: 3,
      }),
      {
        goalId: "00000000-0000-4000-8000-000000000001",
        criterionKind: "LEVEL",
        levelScore: 3,
      },
    );
    assert.equal(parseGoalChatContextInput({ goalId: "x", criterionKind: "LEVEL" }), null);
  });
});