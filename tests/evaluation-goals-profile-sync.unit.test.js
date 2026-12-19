import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildProfilePerformanceDescriptionFromGoal,
  evaluationGoalProfileMarker,
} from "../src/modules/evaluations/evaluation-goals-profile-sync.service.js";

test("evaluationGoalProfileMarker is stable for upsert lookup", () => {
  const id = "11111111-1111-4111-8111-111111111111";
  assert.equal(
    evaluationGoalProfileMarker(id),
    "[hr:evaluation-goal:11111111-1111-4111-8111-111111111111]",
  );
});

test("buildProfilePerformanceDescriptionFromGoal includes scale and marker", () => {
  const goal = {
    id: "22222222-2222-4222-8222-222222222222",
    ratingScale: {
      levels: [
        { score: 1, label: "کم", description: "زیر انتظار" },
        { score: 5, label: "زیاد", description: "عالی" },
      ],
    },
  };
  const text = buildProfilePerformanceDescriptionFromGoal(goal);
  assert.match(text, /مقیاس ارزیابی/);
  assert.match(text, /کم/);
  assert.ok(text.includes(evaluationGoalProfileMarker(goal.id)));
});