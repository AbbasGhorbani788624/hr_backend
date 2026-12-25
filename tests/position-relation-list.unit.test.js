import assert from "node:assert/strict";
import test from "node:test";
import { listManagerialRelations } from "../src/modules/positions/position-relation.service.js";

const companyId = "11111111-1111-4111-8111-111111111111";

const makeRows = () => [
  {
    id: "rel-active-open",
    companyId,
    parentPositionId: "parent-a",
    childPositionId: "child-1",
    relationType: "MANAGERIAL",
    isPrimary: true,
    status: "ACTIVE",
    startDate: new Date("2020-01-01"),
    endDate: null,
    parentPosition: { id: "parent-a", title: "Parent A" },
    childPosition: { id: "child-1", title: "Child 1" },
  },
  {
    id: "rel-inactive-open",
    companyId,
    parentPositionId: "parent-b",
    childPositionId: "child-2",
    relationType: "MANAGERIAL",
    isPrimary: true,
    status: "INACTIVE",
    startDate: new Date("2020-01-01"),
    endDate: null,
    parentPosition: { id: "parent-b", title: "Parent B" },
    childPosition: { id: "child-2", title: "Child 2" },
  },
];

test("listManagerialRelations: includeHistory=false without asOfDate filters to operational today", async () => {
  const prisma = {
    positionRelation: {
      findMany: async () => makeRows(),
    },
  };
  const result = await listManagerialRelations(prisma, companyId, {
    includeHistory: false,
  });
  assert.equal(result.length, 1);
  assert.equal(result[0].id, "rel-active-open");
});

test("listManagerialRelations: includeHistory=true returns all rows including INACTIVE", async () => {
  const prisma = {
    positionRelation: {
      findMany: async () => makeRows(),
    },
  };
  const result = await listManagerialRelations(prisma, companyId, {
    includeHistory: true,
  });
  assert.equal(result.length, 2);
  assert.ok(result.some((row) => row.status === "INACTIVE"));
});

test("listManagerialRelations: includeHistory=false with explicit asOfDate excludes future starts", async () => {
  const prisma = {
    positionRelation: {
      findMany: async () => [
        {
          id: "rel-future",
          companyId,
          parentPositionId: "parent-a",
          childPositionId: "child-3",
          relationType: "MANAGERIAL",
          isPrimary: true,
          status: "ACTIVE",
          startDate: new Date("2030-01-01"),
          endDate: null,
          parentPosition: { id: "parent-a", title: "Parent A" },
          childPosition: { id: "child-3", title: "Child 3" },
        },
      ],
    },
  };
  const result = await listManagerialRelations(prisma, companyId, {
    includeHistory: false,
    asOfDate: new Date("2024-06-01"),
  });
  assert.equal(result.length, 0);
});