import assert from "node:assert/strict";
import { test } from "node:test";
import { PERMISSIONS } from "../src/modules/rbac/permissions.catalog.js";
import {
  positionPermissionCoversPositionProfile,
} from "../src/modules/rbac/position-permission.authorization.js";

const companyId = "11111111-1111-4111-8111-111111111111";
const seatId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const childId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

const baseTx = ({ grants = [], assignments = [seatId], relations = [] }) => ({
  user: {
    findUnique: async () => ({
      person: { employee: { id: "emp-1", companyId } },
    }),
  },
  employeePositionAssignment: {
    findMany: async () =>
      assignments.map((positionId) => ({ positionId })),
  },
  positionPermission: {
    findMany: async () => grants,
  },
  position: {
    findFirst: async ({ where }) => {
      if (where.id === seatId) {
        return { departmentId: "dept-1" };
      }
      if (where.id === childId) {
        return { departmentId: "dept-1" };
      }
      return null;
    },
  },
  positionRelation: {
    findMany: async ({ where }) =>
      relations.filter((row) =>
        where.parentPositionId?.in?.includes(row.parentPositionId),
      ),
  },
});

test("position grant on held seat allows OWN position profile", async () => {
  const allowed = await positionPermissionCoversPositionProfile(
    baseTx({
      grants: [{ positionId: seatId, scope: "OWN" }],
    }),
    companyId,
    "user-1",
    seatId,
    PERMISSIONS.GOALS_DEFINITIONS_WRITE,
  );
  assert.equal(allowed, true);
});

test("position grant does not cover unrelated position without scope", async () => {
  const otherId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
  const allowed = await positionPermissionCoversPositionProfile(
    baseTx({
      grants: [{ positionId: seatId, scope: "OWN" }],
    }),
    companyId,
    "user-1",
    otherId,
    PERMISSIONS.GOALS_DEFINITIONS_WRITE,
  );
  assert.equal(allowed, false);
});

test("position grant allows subordinate target via managerial relation", async () => {
  const allowed = await positionPermissionCoversPositionProfile(
    baseTx({
      grants: [{ positionId: seatId, scope: "COMPANY" }],
      relations: [
        {
          parentPositionId: seatId,
          childPositionId: childId,
          startDate: new Date("2020-01-01"),
          endDate: null,
        },
      ],
    }),
    companyId,
    "user-1",
    childId,
    PERMISSIONS.GOALS_DEFINITIONS_WRITE,
  );
  assert.equal(allowed, true);
});