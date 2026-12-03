import assert from "node:assert/strict";
import { test } from "node:test";
import {
  collectSubordinatePositionIds,
  isPositionInSubordinateSubtree,
} from "../src/modules/positions/subordinates-scope.js";

const companyId = "11111111-1111-4111-8111-111111111111";
const parent = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const child = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const grandchild = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

const relations = [
  {
    parentPositionId: parent,
    childPositionId: child,
    startDate: new Date("2020-01-01"),
    endDate: null,
  },
  {
    parentPositionId: child,
    childPositionId: grandchild,
    startDate: new Date("2020-01-01"),
    endDate: null,
  },
];

const makeTx = () => ({
  positionRelation: {
    findMany: async ({ where }) =>
      relations.filter((row) =>
        where.parentPositionId?.in
          ? where.parentPositionId.in.includes(row.parentPositionId)
          : row.parentPositionId === where.parentPositionId,
      ),
  },
});

test("collectSubordinatePositionIds returns transitive children", async () => {
  const tx = makeTx();
  const ids = await collectSubordinatePositionIds(tx, companyId, parent);
  assert.deepEqual([...ids].sort(), [child, grandchild].sort());
});

test("isPositionInSubordinateSubtree excludes anchor self", async () => {
  const tx = makeTx();
  assert.equal(
    await isPositionInSubordinateSubtree(tx, companyId, parent, parent),
    false,
  );
  assert.equal(
    await isPositionInSubordinateSubtree(tx, companyId, parent, grandchild),
    true,
  );
});