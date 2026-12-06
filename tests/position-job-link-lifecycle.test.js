import assert from "node:assert/strict";
import { test } from "node:test";
import {
  POSITION_JOB_LINK_STATUS,
  resolvePositionJobLinkLifecycleStatus,
} from "../src/modules/position-job-requirements/position-job-link-lifecycle.js";
import { reactivatePositionJobRequirement } from "../src/modules/position-job-requirements/position-job-requirement.service.js";

const userId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const companyId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const linkId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

test("resolvePositionJobLinkLifecycleStatus: active on open interval", () => {
  assert.equal(
    resolvePositionJobLinkLifecycleStatus(
      { validFrom: "2024-01-01", validTo: null },
      "2025-06-01",
    ),
    POSITION_JOB_LINK_STATUS.ACTIVE,
  );
});

test("resolvePositionJobLinkLifecycleStatus: scheduled", () => {
  assert.equal(
    resolvePositionJobLinkLifecycleStatus(
      { validFrom: "2030-01-01", validTo: null },
      "2025-01-01",
    ),
    POSITION_JOB_LINK_STATUS.SCHEDULED,
  );
});

test("resolvePositionJobLinkLifecycleStatus: expired (exclusive end)", () => {
  assert.equal(
    resolvePositionJobLinkLifecycleStatus(
      { validFrom: "2024-01-01", validTo: "2024-12-01" },
      "2024-12-01",
    ),
    POSITION_JOB_LINK_STATUS.EXPIRED,
  );
  assert.equal(
    resolvePositionJobLinkLifecycleStatus(
      { validFrom: "2024-01-01", validTo: "2024-12-01" },
      "2025-01-01",
    ),
    POSITION_JOB_LINK_STATUS.EXPIRED,
  );
});

test("reactivate rejects non-expired link", async () => {
  const prisma = {
    userCompanyRole: { findFirst: async () => ({ id: "r" }) },
    rolePermission: { findFirst: async () => ({ id: "p" }) },
    positionJobRequirement: {
      findFirst: async () => ({
        id: linkId,
        positionId: "ffffffff-ffff-4fff-8fff-ffffffffffff",
        jobId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        validFrom: new Date("2024-01-01"),
        validTo: null,
      }),
    },
  };

  await assert.rejects(
    () =>
      reactivatePositionJobRequirement(prisma, {
        userId,
        companyId,
        linkId,
      }),
    (error) => error.code === "POSITION_JOB_REQUIREMENT_NOT_EXPIRED",
  );
});