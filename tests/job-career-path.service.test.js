import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createJobCareerPath,
  updateJobCareerPath,
} from "../src/modules/jobs/job-career-path.service.js";
import {
  assertDistinctJobs,
  wouldCreateCareerPathCycle,
} from "../src/modules/jobs/job-career-path.validation.js";

const companyId = "11111111-1111-4111-8111-111111111111";
const jobA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const jobB = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const jobC = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const userId = "33333333-3333-4333-8333-333333333333";

test("assertDistinctJobs rejects self reference", () => {
  assert.throws(
    () => assertDistinctJobs(jobA, jobA),
    (error) => error.code === "JOB_CAREER_PATH_SELF_REFERENCE",
  );
});

test("wouldCreateCareerPathCycle detects directed cycle", () => {
  const edges = [
    { fromJobId: jobB, toJobId: jobC },
    { fromJobId: jobC, toJobId: jobA },
  ];
  assert.equal(wouldCreateCareerPathCycle(edges, jobA, jobB), true);
  assert.equal(
    wouldCreateCareerPathCycle([{ fromJobId: jobC, toJobId: jobA }], jobB, jobC),
    false,
  );
});

test("createJobCareerPath rejects cycle", async () => {
  const prisma = {
    job: {
      findFirst: async ({ where }) => {
        if ([jobA, jobB, jobC].includes(where.id) && where.companyId === companyId) {
          return { id: where.id, status: "ACTIVE", title: "Job" };
        }
        return null;
      },
    },
    jobCareerPath: {
      findMany: async () => [
        { fromJobId: jobB, toJobId: jobC },
        { fromJobId: jobC, toJobId: jobA },
      ],
      create: async () => {
        throw new Error("should not create");
      },
    },
  };

  await assert.rejects(
    () =>
      createJobCareerPath(prisma, {
        companyId,
        fromJobId: jobA,
        toJobId: jobB,
        pathType: "VERTICAL",
        createdById: userId,
      }),
    (error) => error.code === "JOB_CAREER_PATH_CYCLE",
  );
});

test("createJobCareerPath rejects cross-company missing job", async () => {
  const prisma = {
    job: {
      findFirst: async ({ where }) => {
        if (where.id === jobA) {
          return { id: jobA, status: "ACTIVE", title: "A" };
        }
        return null;
      },
    },
    jobCareerPath: { findMany: async () => [] },
  };

  await assert.rejects(
    () =>
      createJobCareerPath(prisma, {
        companyId,
        fromJobId: jobA,
        toJobId: jobB,
        pathType: "HORIZONTAL",
        createdById: userId,
      }),
    (error) => error.code === "INVALID_TO_JOB",
  );
});

test("updateJobCareerPath can deactivate relationship", async () => {
  const pathId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
  let updated = null;

  const prisma = {
    jobCareerPath: {
      findFirst: async () => ({
        id: pathId,
        companyId,
        fromJobId: jobA,
        toJobId: jobB,
        pathType: "TRANSITION",
        status: "ACTIVE",
      }),
      update: async ({ data }) => {
        updated = data;
        return { id: pathId, ...data };
      },
    },
  };

  await updateJobCareerPath(prisma, companyId, pathId, { status: "INACTIVE" });
  assert.equal(updated.status, "INACTIVE");
});

test("updateJobCareerPath revalidates cycle when reactivating", async () => {
  const pathId = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";

  const prisma = {
    jobCareerPath: {
      findFirst: async () => ({
        id: pathId,
        companyId,
        fromJobId: jobA,
        toJobId: jobB,
        status: "INACTIVE",
      }),
      findMany: async () => [
        { fromJobId: jobB, toJobId: jobC },
        { fromJobId: jobC, toJobId: jobA },
      ],
      update: async () => {
        throw new Error("should not update");
      },
    },
    job: {
      findFirst: async ({ where }) =>
        [jobA, jobB].includes(where.id)
          ? { id: where.id, status: "ACTIVE", title: "Job" }
          : null,
    },
  };

  await assert.rejects(
    () => updateJobCareerPath(prisma, companyId, pathId, { status: "ACTIVE" }),
    (error) => error.code === "JOB_CAREER_PATH_CYCLE",
  );
});