import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createJob,
  deleteJob,
  replaceJobCompetencies,
} from "../src/modules/jobs/job.service.js";
import {
  createPosition,
  deletePosition,
  replacePositionCompetencies,
} from "../src/modules/positions/position.service.js";

const companyId = "11111111-1111-4111-8111-111111111111";
const jobId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const positionId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

const zeroJobDependencies = {
  employeeAssignments: 0,
  positionRequirements: 0,
  childJobs: 0,
  analyses: 0,
  competencies: 0,
};

const zeroPositionDependencies = {
  employeeAssignments: 0,
  parentRelations: 0,
  childRelations: 0,
  managedDepartments: 0,
  jobRequirements: 0,
  responsibilities: 0,
  authorities: 0,
  conditions: 0,
  competencies: 0,
  userPositionScopes: 0,
  positionPermissions: 0,
};

const makeJobFastify = ({ dependencies = zeroJobDependencies } = {}) => {
  const deleted = [];
  const tx = {
    jobFamily: { findFirst: async () => null },
    jobLevel: { findFirst: async () => null },
    job: {
      findFirst: async () => ({
        id: jobId,
        companyId,
        status: "INACTIVE",
        _count: dependencies,
      }),
      findMany: async () => [],
      create: async ({ data }) => ({ id: jobId, ...data }),
      delete: async ({ where }) => {
        deleted.push(where.id);
        return { id: where.id, companyId, title: "شغل" };
      },
    },
  };
  const prisma = {
    ...tx,
    $transaction: async (callback) => callback(tx),
  };
  return { fastify: { prisma }, deleted };
};

const makePositionFastify = ({
  dependencies = zeroPositionDependencies,
} = {}) => {
  const deleted = [];
  const tx = {
    position: {
      findFirst: async () => ({
        id: positionId,
        companyId,
        status: "INACTIVE",
        _count: dependencies,
      }),
      create: async ({ data }) => ({ id: positionId, ...data }),
      delete: async ({ where }) => {
        deleted.push(where.id);
        return { id: where.id, companyId, title: "پست" };
      },
    },
    department: { findFirst: async () => null },
  };
  const prisma = {
    ...tx,
    $transaction: async (callback) => callback(tx),
  };
  return { fastify: { prisma }, deleted };
};

test("job and position codes are generated from titles when omitted", async () => {
  const jobState = makeJobFastify();
  const job = await createJob(jobState.fastify, companyId, {
    title: "طراح محصول",
  });
  assert.match(job.code, /^JOB-طراح-محصول-[A-F0-9]{8}$/u);
  assert.ok(job.code.length <= 50);

  const positionState = makePositionFastify();
  const position = await createPosition(positionState.fastify, companyId, {
    title: "مدیر منابع انسانی",
    positionType: "MANAGERIAL",
    managementLevel: "MIDDLE",
    isManagerial: true,
  });
  assert.match(position.positionCode, /^POS-مدیر-منابع-انسانی-[A-F0-9]{8}$/u);
  assert.ok(position.positionCode.length <= 50);
});

test("hard delete removes only jobs and positions without any dependencies", async () => {
  const jobState = makeJobFastify();
  const positionState = makePositionFastify();

  await deleteJob(jobState.fastify, companyId, jobId);
  await deletePosition(positionState.fastify, companyId, positionId);

  assert.deepEqual(jobState.deleted, [jobId]);
  assert.deepEqual(positionState.deleted, [positionId]);
});

test("hard delete is rejected when job or position history exists", async () => {
  const jobState = makeJobFastify({
    dependencies: { ...zeroJobDependencies, employeeAssignments: 1 },
  });
  const positionState = makePositionFastify({
    dependencies: { ...zeroPositionDependencies, employeeAssignments: 1 },
  });

  await assert.rejects(deleteJob(jobState.fastify, companyId, jobId), {
    statusCode: 409,
    code: "JOB_HAS_DEPENDENCIES",
  });
  await assert.rejects(
    deletePosition(positionState.fastify, companyId, positionId),
    {
      statusCode: 409,
      code: "POSITION_HAS_DEPENDENCIES",
    },
  );

  assert.deepEqual(jobState.deleted, []);
  assert.deepEqual(positionState.deleted, []);
});

test("replacing job and position requirements preserves stored weights", async () => {
  const competencyId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
  const levelId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
  const actorUserId = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
  const jobRows = [];
  const positionRows = [];
  const makeRequirementsPrisma = (modelName, rows) => {
    let profileCounter = 0;
    const profiles = [];
    const createProfile = (data) => {
      const profile = {
        id: `profile-${++profileCounter}`,
        ...data,
        sections: [
          { sectionType: "COMPETENCY", status: "DRAFT" },
          { sectionType: "PERFORMANCE", status: "DRAFT" },
        ],
      };
      profiles.push(profile);
      return profile;
    };
    const tx = {
      job: { findFirst: async () => ({ id: jobId }) },
      position: { findFirst: async () => ({ id: positionId }) },
      competency: { findMany: async () => [{ id: competencyId }] },
      competencyLevel: {
        findMany: async () => [{ id: levelId, competencyId }],
      },
      entityProfile: {
        findFirst: async ({ where }) => {
          if (where?.id) {
            const profile =
              profiles.find(
                (item) =>
                  item.id === where.id &&
                  (!where.companyId || item.companyId === where.companyId),
              ) ?? null;
            if (profile) {
              return profile;
            }
          }
          if (where?.status?.in) {
            return (
              profiles.find((profile) => where.status.in.includes(profile.status)) ??
              null
            );
          }
          return null;
        },
        aggregate: async () => ({ _max: { version: profiles.length } }),
        create: async ({ data }) => createProfile({ ...data, status: "DRAFT" }),
        updateMany: async () => ({ count: 0 }),
        update: async ({ data, where }) => {
          const profile = profiles.find((item) => item.id === where.id);
          Object.assign(profile, data);
          return { ...profile, sections: profile.sections };
        },
        findUnique: async ({ where }) =>
          profiles.find((profile) => profile.id === where.id) ?? null,
      },
      entityProfileSection: {
        createMany: async () => ({}),
        updateMany: async () => ({}),
      },
      [modelName]: {
        findMany: async (args) => {
          const selectKeys = args?.select ? Object.keys(args.select) : [];
          const weightPreservationQuery =
            selectKeys.length === 2 &&
            selectKeys.includes("competencyId") &&
            selectKeys.includes("weight");

          if (weightPreservationQuery) {
            return rows.length
              ? rows
                  .filter((row) => row.status === "ACTIVE")
                  .map((row) => ({
                    competencyId: row.competencyId,
                    weight: row.weight,
                  }))
              : [{ competencyId, weight: 12.5 }];
          }
          if (args?.where?.profileId) {
            return rows.filter((row) => row.profileId === args.where.profileId);
          }
          if (args?.where?.status === "ACTIVE" || args?.where?.OR) {
            return rows.filter((row) => row.status === "ACTIVE");
          }
          return rows;
        },
        deleteMany: async () => ({ count: 0 }),
        createMany: async ({ data }) => {
          rows.push(...data);
          return { count: data.length };
        },
        updateMany: async ({ data, where }) => {
          for (const row of rows) {
            const statusFilter = where?.status?.in;
            if (where?.profileId && row.profileId === where.profileId) {
              if (!statusFilter || statusFilter.includes(row.status)) {
                row.status = data.status;
              }
              continue;
            }
            if (where?.status === "ACTIVE" && row.status === "ACTIVE") {
              row.status = data.status;
            }
          }
          return { count: 1 };
        },
      },
    };
    return { $transaction: async (callback) => callback(tx) };
  };
  const input = {
    competencies: [{ competencyId, requiredLevelId: levelId }],
  };

  await replaceJobCompetencies(
    { prisma: makeRequirementsPrisma("jobCompetency", jobRows) },
    companyId,
    jobId,
    input,
    actorUserId,
  );
  await replacePositionCompetencies(
    {
      prisma: makeRequirementsPrisma("positionCompetency", positionRows),
    },
    companyId,
    positionId,
    input,
    actorUserId,
  );

  const activeJob = jobRows.find((row) => row.status === "ACTIVE");
  const activePosition = positionRows.find((row) => row.status === "ACTIVE");
  assert.equal(activeJob.weight, 12.5);
  assert.equal(activePosition.weight, 12.5);
});
