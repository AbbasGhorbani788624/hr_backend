import assert from "node:assert/strict";
import { test } from "node:test";
import { getFinalFormSubmitterRole } from "../src/modules/evaluations/evaluation-final-form.rules.js";

test("TOP_DOWN final form submitter is evaluator", () => {
  assert.equal(getFinalFormSubmitterRole("TOP_DOWN"), "EVALUATOR");
});

test("PEER final form submitter is evaluator", () => {
  assert.equal(getFinalFormSubmitterRole("PEER"), "EVALUATOR");
  assert.equal(getFinalFormSubmitterRole("BOTTOM_UP"), "EVALUATOR");
});