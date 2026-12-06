import assert from "node:assert/strict";
import { test } from "node:test";
import {
  isAssignmentActiveOnDate,
  isJobAssignmentHistoricallyResolvable,
  isPositionAssignmentHistoricallyResolvable,
  resolvePrimaryPositionAssignment,
} from "../src/modules/profile-resolution/assignment-resolution.js";

test("ENDED position assignment resolves for past asOfDate", async () => {
  const prisma = {
    employeePositionAssignment: {
      findMany: async () => [
        {
          id: "asg-ended",
          positionId: "pos-1",
          workDepartmentId: null,
          assignmentType: "PRIMARY",
          startDate: new Date("2024-01-01"),
          endDate: new Date("2024-12-31"),
          status: "ENDED",
          deletedAt: null,
          position: {
            id: "pos-1",
            departmentId: "dept",
            title: "Manager",
            positionCode: "M1",
          },
        },
      ],
    },
  };

  const row = await resolvePrimaryPositionAssignment(prisma, {
    companyId: "c1",
    employeeId: "e1",
    asOfDate: "2024-06-01",
  });
  assert.equal(row?.id, "asg-ended");
});

test("ENDED position assignment does not resolve after endDate", async () => {
  const prisma = {
    employeePositionAssignment: {
      findMany: async () => [
        {
          id: "asg-ended",
          positionId: "pos-1",
          workDepartmentId: null,
          assignmentType: "PRIMARY",
          startDate: new Date("2024-01-01"),
          endDate: new Date("2024-12-31"),
          status: "ENDED",
          deletedAt: null,
          position: { id: "pos-1", departmentId: "dept", title: "M", positionCode: "M1" },
        },
      ],
    },
  };

  const row = await resolvePrimaryPositionAssignment(prisma, {
    companyId: "c1",
    employeeId: "e1",
    asOfDate: "2025-06-01",
  });
  assert.equal(row, null);
});

test("historical resolvability helpers", () => {
  assert.equal(
    isPositionAssignmentHistoricallyResolvable({
      status: "ENDED",
      deletedAt: null,
    }),
    true,
  );
  assert.equal(
    isPositionAssignmentHistoricallyResolvable({
      status: "CANCELLED",
      deletedAt: null,
    }),
    false,
  );
  assert.equal(
    isJobAssignmentHistoricallyResolvable({ status: "INACTIVE" }),
    true,
  );
  assert.equal(isAssignmentActiveOnDate(
    { startDate: "2024-01-01", endDate: "2024-12-31" },
    "2024-12-31",
  ), true);
});