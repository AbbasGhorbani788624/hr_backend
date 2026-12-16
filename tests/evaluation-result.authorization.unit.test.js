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

test("PEER evaluatee cannot read evaluator final form", async () => {
  const assignment = {
    relationship: "PEER",
    evaluateeEmployeeId: "ev1",
    evaluatorEmployeeId: "er1",
    evaluatorExternalContactId: null,
  };
  await assert.rejects(
    () => assertCanReadFinalForm(makeTx("ev1"), "u1", "c1", assignment),
    (error) => error.code === "FORBIDDEN",
  );
});