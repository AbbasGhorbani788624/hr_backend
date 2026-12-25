import "dotenv/config";
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import {
  applyGoalAlignmentConstraints,
  ensureJwtSecrets,
  ensureSuperAdminSeedVars,
  injectWithCookies,
  login,
  parseData,
  skipWithoutDatabase,
  uniqueRunTag,
} from "./helpers/matrix-db-harness.js";
import { buildOrgContextMapForEmployees } from "../src/modules/org-structure/employee-org-context.service.js";
import { buildEmployeeOrgContext } from "../src/modules/org-structure/employee-org-context.service.js";
import { resolveDepartmentManager } from "../src/modules/departments/department-manager.resolver.js";

/** @type {import('fastify').FastifyInstance | undefined} */
let app;

/** @type {import('@prisma/client').PrismaClient | undefined} */
let prisma;

const api = (cookies, method, url, payload) =>
  injectWithCookies(app, cookies, { method, url, payload });

const assertOk = (response, label) => {
  assert.ok(
    response.statusCode >= 200 && response.statusCode < 300,
    `${label}: HTTP ${response.statusCode} — ${response.payload}`,
  );
};

before(async (t) => {
  if (skipWithoutDatabase(t)) return;
  ensureJwtSecrets();
  if (!ensureSuperAdminSeedVars(t)) return;
  await applyGoalAlignmentConstraints();
  const appModule = await import("../src/app.js");
  app = appModule.default;
  const { PrismaClient } = await import("@prisma/client");
  prisma = new PrismaClient();
});

after(async () => {
  await prisma?.$disconnect();
});

test("org-structure — acceptance matrix (isolated company)", async (t) => {
  if (skipWithoutDatabase(t)) return;
  if (!ensureSuperAdminSeedVars(t)) return;

  const tag = uniqueRunTag();
  const asOfDate = "2024-06-15";
  const superLogin = await login(
    app,
    process.env.SUPER_ADMIN_USERNAME,
    process.env.SUPER_ADMIN_PASSWORD,
  );

  const adminPassword = "Passw0rd!";
  const adminUsername = `org_${tag}`;
  const createCompanyRes = await injectWithCookies(app, superLogin.cookies, {
    method: "POST",
    url: "/api/admin/companies",
    payload: {
      company: {
        name: `Org Structure E2E ${tag}`,
        industry: "Technology",
        region: "IRAN",
      },
      admin: {
        firstName: "Org",
        lastName: "Admin",
        username: adminUsername,
        email: `${adminUsername}@example.com`,
        password: adminPassword,
      },
    },
  });
  assert.equal(createCompanyRes.statusCode, 201);
  const companyId = createCompanyRes.json().data.id;

  const adminLogin = await login(app, adminUsername, adminPassword);
  const cookies = adminLogin.cookies;
  const prefix = `/api/companies/${companyId}`;

  const adminEmployee = await prisma.employee.findFirst({
    where: {
      companyId,
      person: { user: { username: adminUsername } },
    },
    select: { id: true },
  });
  assert.ok(adminEmployee?.id);

  // 1 — organizational level + department with level
  const levelRes = await api(cookies, "POST", `${prefix}/department-organizational-levels`, {
    name: `مدیریت ${tag}`,
    code: `L-${tag}`,
    rank: 11,
    isActive: true,
  });
  assertOk(levelRes, "organizational level");
  const levelId = parseData(levelRes).id;

  const parentDeptRes = await api(cookies, "POST", `${prefix}/departments`, {
    name: `معاونت ${tag}`,
    code: `PAR-${tag}`,
    status: "ACTIVE",
    organizationalLevelId: levelId,
    structuralEffectiveFrom: "2020-01-01",
  });
  assertOk(parentDeptRes, "parent department");
  const parentDeptId = parseData(parentDeptRes).id;

  // 2 — child department
  const childDeptRes = await api(cookies, "POST", `${prefix}/departments`, {
    name: `واحد فرزند ${tag}`,
    code: `CH-${tag}`,
    status: "ACTIVE",
    parentId: parentDeptId,
    organizationalLevelId: levelId,
    structuralEffectiveFrom: "2020-01-01",
  });
  assertOk(childDeptRes, "child department");
  const childDeptId = parseData(childDeptRes).id;

  // 3–4 — positions + hierarchy (CEO → manager → specialist)
  const ceoPosRes = await api(cookies, "POST", "/api/company/positions", {
    title: `مدیرعامل ${tag}`,
    departmentId: parentDeptId,
    positionCode: `CEO-${tag}`,
    status: "ACTIVE",
    structuralEffectiveFrom: "2020-01-01",
  });
  assertOk(ceoPosRes, "ceo position");
  const ceoPositionId = parseData(ceoPosRes).id;

  const mgrPosRes = await api(cookies, "POST", "/api/company/positions", {
    title: `مدیر واحد ${tag}`,
    departmentId: childDeptId,
    positionCode: `MGR-${tag}`,
    status: "ACTIVE",
    parentPositionId: ceoPositionId,
    structuralEffectiveFrom: "2020-01-01",
    hierarchyEffectiveFrom: "2020-01-01",
  });
  assertOk(mgrPosRes, "manager position");
  const managerPositionId = parseData(mgrPosRes).id;

  const specPosRes = await api(cookies, "POST", "/api/company/positions", {
    title: `کارشناس ${tag}`,
    departmentId: childDeptId,
    positionCode: `SPEC-${tag}`,
    status: "ACTIVE",
    parentPositionId: managerPositionId,
    structuralEffectiveFrom: "2020-01-01",
    hierarchyEffectiveFrom: "2020-01-01",
  });
  assertOk(specPosRes, "specialist position");
  const specialistPositionId = parseData(specPosRes).id;

  const positionIntervalRows = await prisma.positionStructureInterval.findMany({
    where: {
      companyId,
      positionId: { in: [ceoPositionId, managerPositionId, specialistPositionId] },
    },
    select: {
      positionId: true,
      validFrom: true,
      validTo: true,
      status: true,
      title: true,
    },
    orderBy: { validFrom: "asc" },
  });
  assert.ok(
    positionIntervalRows.length >= 3,
    `position structure intervals: ${JSON.stringify(positionIntervalRows)}`,
  );

  const ceoParentRel = await prisma.positionRelation.findFirst({
    where: {
      companyId,
      childPositionId: ceoPositionId,
      status: "ACTIVE",
      relationType: "MANAGERIAL",
      isPrimary: true,
    },
  });
  assert.equal(ceoParentRel, null, "CEO position must be hierarchy root");

  const mgrParentRel = await prisma.positionRelation.findFirst({
    where: {
      companyId,
      childPositionId: managerPositionId,
      status: "ACTIVE",
      relationType: "MANAGERIAL",
      isPrimary: true,
    },
  });
  assert.equal(mgrParentRel?.parentPositionId, ceoPositionId);

  const cycleRes = await api(cookies, "PATCH", `/api/company/positions/${ceoPositionId}`, {
    parentPositionId: specialistPositionId,
  });
  assert.equal(cycleRes.statusCode, 409, cycleRes.payload);

  const ceoJobRes = await api(cookies, "POST", "/api/company/jobs", {
    title: `شغل مدیرعامل ${tag}`,
    jobCode: `CEO-JOB-${tag}`,
    status: "ACTIVE",
  });
  assertOk(ceoJobRes, "ceo job");
  const ceoJob = parseData(ceoJobRes);

  const ceoUsername = `ceo_${tag}`;
  const ceoEmpRes = await api(cookies, "POST", `${prefix}/employees`, {
    person: { firstName: "مدیر", lastName: "عامل" },
    user: {
      username: ceoUsername,
      email: `${ceoUsername}@example.com`,
      password: adminPassword,
    },
    organizationAssignment: {
      jobId: ceoJob.id,
      positionId: ceoPositionId,
      workDepartmentId: parentDeptId,
      startDate: "2024-01-01",
    },
  });
  assert.equal(ceoEmpRes.statusCode, 201, ceoEmpRes.payload);
  const ceoEmployeeId = parseData(ceoEmpRes).employee.id;

  const ceoSummaryRes = await api(
    cookies,
    "GET",
    `${prefix}/employees/${ceoEmployeeId}/org-summary?asOfDate=${asOfDate}`,
  );
  assertOk(ceoSummaryRes, "ceo org-summary");
  assert.equal(
    parseData(ceoSummaryRes).org.directManager?.reason,
    "NO_PARENT_POSITION",
  );

  const adminBeforeAssign = await api(
    cookies,
    "GET",
    `${prefix}/employees/${adminEmployee.id}/org-summary?asOfDate=${asOfDate}`,
  );
  assertOk(adminBeforeAssign, "admin before position assign");
  assert.equal(
    parseData(adminBeforeAssign).org.directManager?.managerEmployee?.name ?? null,
    null,
    "COMPANY_ADMIN is not inferred as anyone's manager without position hierarchy",
  );

  // 5 — department manager position
  const setMgrRes = await api(cookies, "PUT", `${prefix}/departments/${childDeptId}/manager`, {
    managerPositionId,
    structuralEffectiveFrom: "2024-02-01",
  });
  assertOk(setMgrRes, "set department manager position");

  const resyncMgrIntervalRes = await api(
    cookies,
    "PATCH",
    `/api/company/positions/${managerPositionId}`,
    {
      title: parseData(mgrPosRes).title,
      structuralEffectiveFrom: "2024-02-01",
    },
  );
  assertOk(resyncMgrIntervalRes, "resync manager position interval after manager seat");

  const vacantListRes = await api(
    cookies,
    "GET",
    `${prefix}/departments?includeResolvedManager=true&page=1&pageSize=20`,
  );
  assertOk(vacantListRes, "departments with manager");
  const childDeptRow = parseData(vacantListRes).items.find((d) => d.id === childDeptId);
  assert.equal(childDeptRow?.resolvedManager?.status, "VACANT");

  // 6 — assign admin to CEO (unit manager occupant)
  const job = await createJobForPositionPlacement(cookies, tag);

  const adminMgrAssign = await api(
    cookies,
    "POST",
    `${prefix}/employees/${adminEmployee.id}/position-assignments`,
    {
      positionId: managerPositionId,
      startDate: "2024-02-01",
      isPrimary: true,
      workDepartmentId: childDeptId,
    },
  );
  assert.equal(adminMgrAssign.statusCode, 201, adminMgrAssign.payload);

  const adminMgrSummary = await api(
    cookies,
    "GET",
    `${prefix}/employees/${adminEmployee.id}/org-summary?asOfDate=${asOfDate}`,
  );
  assertOk(adminMgrSummary, "manager-on-HR org-summary");
  assert.match(
    parseData(adminMgrSummary).org.directManager?.managerEmployee?.name ?? "",
    /عامل/,
    "HR manager's direct manager is CEO occupant, not system admin role",
  );

  const resolvedMgr = await resolveDepartmentManager(prisma, {
    companyId,
    departmentId: childDeptId,
    managerPositionId,
    asOfDate,
  });
  assert.ok(resolvedMgr.managerEmployee, "department manager person after assign");

  const listAfterRes = await api(
    cookies,
    "GET",
    `${prefix}/departments?includeResolvedManager=true&page=1&pageSize=50`,
  );
  assertOk(listAfterRes, "departments after manager assign");
  const childAfter = parseData(listAfterRes).items.find((d) => d.id === childDeptId);
  assert.equal(childAfter?.resolvedManager?.status, "OK");

  // 9 — second employee on subordinate post
  const subUsername = `sub_${tag}`;
  const createEmpRes = await api(cookies, "POST", `${prefix}/employees`, {
    person: { firstName: "کارشناس", lastName: "زیرمجموعه" },
    user: {
      username: subUsername,
      email: `${subUsername}@example.com`,
      password: adminPassword,
    },
    organizationAssignment: {
      jobId: job.id,
      positionId: specialistPositionId,
      workDepartmentId: parentDeptId,
      startDate: "2024-03-01",
    },
  });
  assert.equal(createEmpRes.statusCode, 201, createEmpRes.payload);
  const subEmployeeId = parseData(createEmpRes).employee.id;

  const subSummary = await api(
    cookies,
    "GET",
    `${prefix}/employees/${subEmployeeId}/org-summary?asOfDate=${asOfDate}`,
  );
  assertOk(subSummary, "subordinate org-summary");
  const summaryBody = parseData(subSummary).org;
  assert.match(
    summaryBody.directManager?.managerEmployee?.name ?? "",
    /Org|Admin/,
  );
  assert.ok(summaryBody.reportingChain?.length >= 1);

  // 11–12 position–job link مشتق از انتساب هم‌زمان پست و شغل در ایجاد کارمند

  // 13 — structural dept child vs work dept parent
  assert.notEqual(childDeptId, parentDeptId);
  assert.equal(summaryBody.position?.structuralDepartmentName?.includes("فرزند"), true);
  assert.equal(summaryBody.position?.workDepartmentName?.includes("معاونت"), true);

  // 14 — employee list org context
  const listEmpRes = await api(
    cookies,
    "GET",
    `${prefix}/employees?includeOrgContext=true&limit=20`,
  );
  assertOk(listEmpRes, "employee list");
  const subRow = listEmpRes.json().data.find((e) => e.id === subEmployeeId);
  assert.ok(subRow?.orgContext?.directManagerName);
  assert.ok(subRow?.orgContext?.positionTitle);

  // batch vs single context for list employees
  const ids = listEmpRes.json().data.map((e) => e.id);
  const batchMap = await buildOrgContextMapForEmployees(prisma, {
    companyId,
    employeeIds: ids,
    asOfDate,
  });
  for (const id of ids) {
    const single = await buildEmployeeOrgContext(prisma, {
      companyId,
      employeeId: id,
      asOfDate,
    });
    const batch = batchMap.get(id);
    assert.equal(batch?.positionTitle ?? null, single.position?.positionTitle ?? null);
    assert.equal(
      batch?.directManagerName ?? null,
      single.directManager?.managerEmployee?.name ?? null,
    );
  }

  // 8 — end manager assignment → VACANT
  const mgrRows = await prisma.employeePositionAssignment.findMany({
    where: { companyId, employeeId: adminEmployee.id, positionId: managerPositionId, status: "ACTIVE" },
    select: { id: true },
  });
  assert.ok(mgrRows[0]?.id);
  const endMgrRes = await api(
    cookies,
    "POST",
    `${prefix}/employees/${adminEmployee.id}/position-assignments/${mgrRows[0].id}/end`,
    { endDate: "2024-06-01" },
  );
  assertOk(endMgrRes, "end manager assignment");
  const vacantAgain = await resolveDepartmentManager(prisma, {
    companyId,
    departmentId: childDeptId,
    managerPositionId,
    asOfDate,
  });
  assert.equal(vacantAgain.managerEmployee, null);

  // overview API
  const overviewRes = await api(
    cookies,
    "GET",
    `${prefix}/org-structure/overview?asOfDate=${asOfDate}`,
  );
  assertOk(overviewRes, "org overview");
  const overview = parseData(overviewRes);
  assert.ok(overview.departments?.length >= 2);
  const catalogRes = await api(
    cookies,
    "GET",
    `${prefix}/org-structure/as-of/catalog?asOfDate=${asOfDate}`,
  );
  assertOk(catalogRes, "as-of catalog");
  const catalog = parseData(catalogRes);
  assert.ok(
    catalog.positions?.length >= 2,
    `as-of ACTIVE positions on ${asOfDate}: expected >=2, got ${catalog.positions?.length ?? 0}`,
  );
  assert.ok(
    overview.positions?.length >= 2,
    `overview positions on ${asOfDate}: expected >=2, got ${overview.positions?.length ?? 0}`,
  );
  const livePositionCount = await prisma.position.count({
    where: { companyId, status: "ACTIVE", id: { in: [ceoPositionId, managerPositionId, specialistPositionId] } },
  });
  assert.equal(livePositionCount, 3, "three active positions exist in live catalog");

  // 17 — tenant isolation (second company)
  const otherTag = `oth_${tag}`;
  const otherAdmin = `org2_${tag}`;
  const otherCoRes = await injectWithCookies(app, superLogin.cookies, {
    method: "POST",
    url: "/api/admin/companies",
    payload: {
      company: { name: `Other ${otherTag}`, industry: "Technology", region: "IRAN" },
      admin: {
        firstName: "Other",
        lastName: "Admin",
        username: otherAdmin,
        email: `${otherAdmin}@example.com`,
        password: adminPassword,
      },
    },
  });
  assert.equal(otherCoRes.statusCode, 201);
  const otherCompanyId = otherCoRes.json().data.id;
  const otherLogin = await login(app, otherAdmin, adminPassword);
  const crossRes = await injectWithCookies(app, otherLogin.cookies, {
    method: "GET",
    url: `/api/companies/${companyId}/org-structure/overview`,
  });
  assert.ok(
    crossRes.statusCode === 403 || crossRes.statusCode === 404,
    `expected forbidden cross-tenant overview, got ${crossRes.statusCode}`,
  );

  const noMgrDeptRes = await api(cookies, "POST", `${prefix}/departments`, {
    name: `بدون مدیر ${tag}`,
    code: `NM-${tag}`,
    status: "ACTIVE",
  });
  assertOk(noMgrDeptRes, "dept without manager");
  const noMgrId = parseData(noMgrDeptRes).id;
  const noMgrList = parseData(
    await api(
      cookies,
      "GET",
      `${prefix}/departments?includeResolvedManager=true&page=1&pageSize=50`,
    ),
  ).items.find((d) => d.id === noMgrId);
  assert.equal(noMgrList?.resolvedManager?.status, "NO_MANAGER_POSITION");
});

async function createJobForPositionPlacement(cookies, tag) {
  const jobRes = await api(cookies, "POST", "/api/company/jobs", {
    title: `شغل ${tag}`,
    jobCode: `JOB-${tag}`,
    status: "ACTIVE",
  });
  assertOk(jobRes, "job");
  return parseData(jobRes);
}