import assert from "node:assert/strict";
import { test } from "node:test";
import { assertCanReadFinalForm } from "../src/modules/evaluations/evaluation-participation.authorization.js";

const makeTx = (actorEmployeeId) => ({
  user: {
    findUnique: async () => ({
      person: {
        employee: actorEmployeeId
          ? { id: actorEmployeeId, companyId: "c1" }
          : null,
      },
    }),
  },
  userCompanyRole: {
    findFirst: async () => null,
  },
  rolePermission: {
    findFirst: async () => null,
  },
  permission: {
    findFirst: async () => null,
  },
});

test("PEER evaluatee can read final form for read-only end phase", async () => {
  const assignment = {
    relationship: "PEER",
    evaluateeEmployeeId: "ev1",
    evaluatorEmployeeId: "er1",
    evaluatorExternalContactId: null,
  };
  const access = await assertCanReadFinalForm(
    makeTx("ev1"),
    "u1",
    "c1",
    assignment,
  );
  assert.equal(access.role, "evaluatee");
  assert.equal(access.actorEmployeeId, "ev1");
});