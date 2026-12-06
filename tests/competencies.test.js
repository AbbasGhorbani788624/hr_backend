import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import Fastify from "fastify";
import competencyRoutes from "../src/modules/competencies/competency.routes.js";

const companyA = "11111111-1111-4111-8111-111111111111";
const companyB = "22222222-2222-4222-8222-222222222222";
const competencyA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const competencyB = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const categoryA = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const categoryB = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

let app;
let records;
let categories;
let admins;
let nextId;

const makeCompetency = (data) => ({
  id: data.id ?? `00000000-0000-4000-8000-${String(nextId++).padStart(12, "0")}`,
  categoryId: null,
  code: null,
  description: null,
  competencyType: null,
  measurementMethod: null,
  status: "ACTIVE",
  ...data,
});

const selectedCompetency = (competency) => ({
  ...competency,
  _count: {
    levels: competency.levelCount ?? 0,
    jobCompetencies: competency.jobCompetencies ?? 0,
    jobCareerPathCompetencies: competency.jobCareerPathCompetencies ?? 0,
    positionCompetencies: competency.positionCompetencies ?? 0,
    companyCompetencies: competency.companyCompetencies ?? 0,
    departmentCompetencies: competency.departmentCompetencies ?? 0,
    personCompetencies: competency.personCompetencies ?? 0,
    employeeCompetencies: competency.employeeCompetencies ?? 0,
    performanceEvaluationItems: competency.performanceEvaluationItems ?? 0,
    competencyAssessmentItems: competency.competencyAssessmentItems ?? 0,
    developmentPlans: competency.developmentPlans ?? 0,
    profileCompetencyEntries: competency.profileCompetencyEntries ?? 0,
  },
});

const createPrismaMock = () => {
  const prisma = {
  userCompanyRole: {
    findFirst: async ({ where }) =>
      admins.has(`${where.userId}:${where.companyId}`) ? { id: "role" } : null,
    findMany: async ({ where }) => {
      if (where?.role?.is?.code !== "COMPANY_ADMIN") {
        return [];
      }
      return [...admins]
        .map((key) => {
          const [userId, companyId] = key.split(":");
          return { companyId, userId };
        })
        .filter((row) => admins.has(`${row.userId}:${row.companyId}`));
    },
  },
  userPositionScope: {
    findMany: async () => [],
    findFirst: async () => null,
  },
  rolePermission: {
    findFirst: async () => null,
  },
  competencyCategory: {
    findFirst: async ({ where }) =>
      categories.find(
        (category) =>
          category.id === where.id && category.companyId === where.companyId,
      ) ?? null,
  },
  company: {
    findFirst: async ({ where }) =>
      where.id
        ? { id: where.id, name: "شرکت آزمون" }
        : null,
  },
  companyCompetency: { findMany: async () => [] },
  departmentCompetency: { findMany: async () => [] },
  positionCompetency: { findMany: async () => [] },
  jobCompetency: { findMany: async () => [] },
  jobCareerPathCompetency: { findMany: async () => [] },
  personCompetency: { findMany: async () => [] },
  employeeCompetency: {
    findMany: async ({ where }) => {
      const record = records.find(
        (item) =>
          item.id === where.competencyId && item.companyId === where.companyId,
      );
      if (record?.employeeCompetencies > 0) {
        return [
          {
            id: "emp-comp-mock",
            status: "PENDING",
            employeeId: "00000000-0000-4000-8000-000000000099",
            employee: {
              employeeCode: "E-99",
              person: { firstName: "کارمند", lastName: "آزمون" },
            },
          },
        ];
      }
      return [];
    },
  },
  competencyDevelopmentPlan: { findMany: async () => [] },
  profileCompetencyEntry: { findMany: async () => [] },
  performanceEvaluationItem: { findMany: async () => [] },
  competencyAssessmentItem: { findMany: async () => [] },
  competency: {
    findFirst: async ({ where }) => {
      const competency = records.find(
        (record) =>
          record.id === where.id && record.companyId === where.companyId,
      );
      return competency ? selectedCompetency(competency) : null;
    },
    findMany: async ({ where, skip, take }) => {
      const result = records
        .filter((record) => {
          if (record.companyId !== where.companyId) return false;
          if (where.status && record.status !== where.status) return false;
          if (!where.OR) return true;
          return where.OR.some((field) => {
            const [key] = Object.keys(field);
            return record[key]
              ?.toLowerCase()
              .includes(field[key].contains.toLowerCase());
          });
        })
        .sort(
          (left, right) =>
            left.name.localeCompare(right.name) || left.id.localeCompare(right.id),
        )
        .slice(skip, skip + take);
      return result.map(selectedCompetency);
    },
    count: async ({ where }) =>
      records.filter((record) => {
        if (record.companyId !== where.companyId) return false;
        if (where.status && record.status !== where.status) return false;
        if (!where.OR) return true;
        return where.OR.some((field) => {
          const [key] = Object.keys(field);
          return record[key]
            ?.toLowerCase()
            .includes(field[key].contains.toLowerCase());
        });
      }).length,
    create: async ({ data }) => {
      if (
        data.code &&
        records.some(
          (record) =>
            record.companyId === data.companyId && record.code === data.code,
        )
      ) {
        const error = new Error("duplicate code");
        error.code = "P2002";
        throw error;
      }

      const record = makeCompetency(data);
      records.push(record);
      return selectedCompetency(record);
    },
    update: async ({ where, data }) => {
      const record = records.find(
        (item) =>
          item.id === where.id && item.companyId === where.companyId,
      );
      if (!record) {
        const error = new Error("record not found");
        error.code = "P2025";
        throw error;
      }
      if (
        data.code &&
        records.some(
          (item) =>
            item.id !== record.id &&
            item.companyId === record.companyId &&
            item.code === data.code,
        )
      ) {
        const error = new Error("duplicate code");
        error.code = "P2002";
        throw error;
      }
      Object.assign(record, data);
      return selectedCompetency(record);
    },
    updateMany: async ({ where, data }) => {
      const record = records.find(
        (item) =>
          item.id === where.id && item.companyId === where.companyId,
      );
      if (!record) return { count: 0 };
      Object.assign(record, data);
      return { count: 1 };
    },
    delete: async ({ where }) => {
      const index = records.findIndex(
        (item) =>
          item.id === where.id && item.companyId === where.companyId,
      );
      if (index < 0) {
        const error = new Error("record not found");
        error.code = "P2025";
        throw error;
      }
      const [record] = records.splice(index, 1);
      return { id: record.id, companyId: record.companyId, name: record.name };
    },
  },
  };
  prisma.$transaction = async (callback) => callback(prisma);
  return prisma;
};

beforeEach(async () => {
  records = [
    makeCompetency({
      id: competencyA,
      companyId: companyA,
      name: "زمان‌بندی",
      code: "TIME",
      levelCount: 2,
    }),
    makeCompetency({
      id: competencyB,
      companyId: companyB,
      name: "مهارت دیگر",
      code: "OTHER",
    }),
  ];
  categories = [
    { id: categoryA, companyId: companyA },
    { id: categoryB, companyId: companyB },
  ];
  admins = new Set(["admin-a:" + companyA, "admin-b:" + companyB]);
  nextId = 1;

  app = Fastify();
  app.decorate("authenticate", async (request, reply) => {
    const userId = request.headers["x-user"];
    if (!userId) {
      return reply.code(401).send({
        success: false,
        message: "احراز هویت انجام نشد",
        code: "UNAUTHORIZED",
      });
    }
    request.auth = { userId };
  });
  app.decorate("prisma", createPrismaMock());
  app.setErrorHandler((error, request, reply) =>
    reply.code(error.statusCode ?? 500).send({
      success: false,
      message: error.statusCode ? error.message : "خطای داخلی سرور",
      code: error.code ?? "INTERNAL_ERROR",
      ...(error.details && typeof error.details === "object"
        ? error.details
        : error.details
          ? { details: error.details }
          : {}),
    }),
  );
  await app.register(competencyRoutes, {
    prefix: "/api/companies/:companyId/competencies",
  });
  await app.ready();
});

afterEach(async () => {
  if (app) await app.close();
});

const requestAs = (userId, method, url, payload) =>
  app.inject({
    method,
    url,
    ...(userId ? { headers: { "x-user": userId } } : {}),
    ...(payload !== undefined ? { payload } : {}),
  });

test("company admin can create, list, update, and permanently delete competencies", async () => {
  const create = await requestAs("admin-a", "POST", `/api/companies/${companyA}/competencies`, {
    name: "مدیریت زمان",
    code: "TIME_MANAGEMENT",
    competencyType: "GENERAL",
    measurementMethod: "OBSERVATION",
    categoryId: categoryA,
  });
  assert.equal(create.statusCode, 201);
  const created = create.json().data;
  assert.equal(created.companyId, companyA);
  assert.equal(created.status, "ACTIVE");
  assert.equal(created._count.levels, 0);

  const list = await requestAs(
    "admin-a",
    "GET",
    `/api/companies/${companyA}/competencies?search=TIME_MANAGEMENT&page=1&limit=1`,
  );
  assert.equal(list.statusCode, 200);
  assert.deepEqual(list.json().data.map((item) => item.id), [created.id]);
  assert.deepEqual(list.json().pagination, {
    page: 1,
    limit: 1,
    total: 1,
    totalPages: 1,
    hasNextPage: false,
    hasPreviousPage: false,
  });

  const update = await requestAs(
    "admin-a",
    "PATCH",
    `/api/companies/${companyA}/competencies/${created.id}`,
    { name: "مدیریت بهتر زمان" },
  );
  assert.equal(update.statusCode, 200);
  assert.equal(update.json().data.name, "مدیریت بهتر زمان");

  const remove = await requestAs(
    "admin-a",
    "DELETE",
    `/api/companies/${companyA}/competencies/${created.id}`,
  );
  assert.equal(remove.statusCode, 200);
  assert.equal(remove.json().data.id, created.id);
  assert.equal(records.some((record) => record.id === created.id), false);

  const repeatedDelete = await requestAs(
    "admin-a",
    "DELETE",
    `/api/companies/${companyA}/competencies/${created.id}`,
  );
  assert.equal(repeatedDelete.statusCode, 404);

  const inactiveList = await requestAs(
    "admin-a",
    "GET",
    `/api/companies/${companyA}/competencies?status=INACTIVE`,
  );
  assert.equal(
    inactiveList.json().data.some((item) => item.id === created.id),
    false,
  );
});

test("competency creation generates a title-based code when omitted", async () => {
  const response = await requestAs(
    "admin-a",
    "POST",
    `/api/companies/${companyA}/competencies`,
    { name: "مدیریت زمان" },
  );

  assert.equal(response.statusCode, 201);
  assert.match(response.json().data.code, /^COMP-مدیریت-زمان-[A-F0-9]{8}$/u);
});

test("hard delete preserves competencies referenced by historical data", async () => {
  const record = records.find((item) => item.id === competencyA);
  record.employeeCompetencies = 1;

  const response = await requestAs(
    "admin-a",
    "DELETE",
    `/api/companies/${companyA}/competencies/${competencyA}`,
  );

  assert.equal(response.statusCode, 409);
  const body = response.json();
  assert.equal(body.code, "COMPETENCY_IN_USE");
  assert.equal(body.canDelete, false);
  assert.equal(body.message, "این شایستگی در بخش‌های دیگری استفاده شده است.");
  assert.ok(Array.isArray(body.dependencies));
  assert.ok(body.dependencies.length >= 1);
  assert.equal(records.some((item) => item.id === competencyA), true);
});

test("authentication and company admin checks protect all endpoints", async () => {
  const unauthenticated = await requestAs(
    null,
    "GET",
    `/api/companies/${companyA}/competencies`,
  );
  assert.equal(unauthenticated.statusCode, 401);

  const nonAdmin = await requestAs(
    "employee",
    "GET",
    `/api/companies/${companyA}/competencies`,
  );
  assert.equal(nonAdmin.statusCode, 403);
});

test("company scoping prevents cross-tenant reads and updates", async () => {
  const list = await requestAs(
    "admin-a",
    "GET",
    `/api/companies/${companyA}/competencies`,
  );
  assert.equal(
    list.json().data.some((record) => record.id === competencyB),
    false,
  );

  const update = await requestAs(
    "admin-a",
    "PATCH",
    `/api/companies/${companyA}/competencies/${competencyB}`,
    { name: "تغییر غیرمجاز" },
  );
  assert.equal(update.statusCode, 404);
  assert.equal(records.find((record) => record.id === competencyB).name, "مهارت دیگر");
});

test("codes are unique within a company, reusable across companies, and categories are tenant-scoped", async () => {
  const duplicate = await requestAs(
    "admin-a",
    "POST",
    `/api/companies/${companyA}/competencies`,
    { name: "تکراری", code: "TIME" },
  );
  assert.equal(duplicate.statusCode, 409);

  const sameCodeOtherCompany = await requestAs(
    "admin-b",
    "POST",
    `/api/companies/${companyB}/competencies`,
    { name: "همان کد", code: "TIME" },
  );
  assert.equal(sameCodeOtherCompany.statusCode, 201);

  const secondCompanyARecord = await requestAs(
    "admin-a",
    "POST",
    `/api/companies/${companyA}/competencies`,
    { name: "کد دوم", code: "SECOND" },
  );
  assert.equal(secondCompanyARecord.statusCode, 201);

  const duplicateUpdate = await requestAs(
    "admin-a",
    "PATCH",
    `/api/companies/${companyA}/competencies/${competencyA}`,
    { code: "SECOND" },
  );
  assert.equal(duplicateUpdate.statusCode, 409);

  const foreignCategory = await requestAs(
    "admin-a",
    "POST",
    `/api/companies/${companyA}/competencies`,
    { name: "دسته غیرمجاز", categoryId: categoryB },
  );
  assert.equal(foreignCategory.statusCode, 400);

  const foreignCategoryUpdate = await requestAs(
    "admin-a",
    "PATCH",
    `/api/companies/${companyA}/competencies/${competencyA}`,
    { categoryId: categoryB },
  );
  assert.equal(foreignCategoryUpdate.statusCode, 400);
});

test("invalid enum values are rejected and body identity fields are ignored", async () => {
  const invalidEnum = await requestAs(
    "admin-a",
    "POST",
    `/api/companies/${companyA}/competencies`,
    { name: "نامعتبر", competencyType: "UNKNOWN" },
  );
  assert.equal(invalidEnum.statusCode, 400);

  const companyIdInBody = await requestAs(
    "admin-a",
    "POST",
    `/api/companies/${companyA}/competencies`,
    { name: "نامعتبر", companyId: companyB },
  );
  assert.equal(companyIdInBody.statusCode, 201);
  assert.equal(companyIdInBody.json().data.companyId, companyA);
});
