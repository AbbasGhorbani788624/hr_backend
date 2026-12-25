import { success } from "../../utils/response.js";
import { toDateOnly } from "../profile-resolution/assignment-resolution.js";
import {
  buildDepartmentsAsOfView,
  buildJobsAsOfView,
  buildPositionsAsOfView,
  resolveDepartmentAsOf,
  resolveJobAsOf,
  resolvePositionAsOf,
} from "../org-structure-temporal/structural-as-of.service.js";
import {
  getDerivedPositionJobLinksForCompany,
  getOrgStructureOverview,
} from "./org-structure.service.js";

export const overview = async (request, reply) => {
  const result = await getOrgStructureOverview(request.server.prisma, {
    companyId: request.params.companyId,
    actorUserId: request.auth.userId,
    asOfDate: request.query.asOfDate,
  });
  return success(reply, result);
};

export const derivedPositionJobLinks = async (request, reply) => {
  const result = await getDerivedPositionJobLinksForCompany(request.server.prisma, {
    companyId: request.params.companyId,
    actorUserId: request.auth.userId,
    asOfDate: request.query.asOfDate,
    includeAllHistory: request.query.includeAllHistory === "true",
  });
  return success(reply, result);
};

export const structuralAsOfCatalog = async (request, reply) => {
  const companyId = request.params.companyId;
  const asOfDate = toDateOnly(request.query.asOfDate ?? new Date());
  const prisma = request.server.prisma;
  const [departments, positions, jobs] = await Promise.all([
    buildDepartmentsAsOfView(prisma, {
      companyId,
      asOfDate,
      statusFilter: request.query.includeInactive === "true" ? null : "ACTIVE",
    }),
    buildPositionsAsOfView(prisma, {
      companyId,
      asOfDate,
      statusFilter: request.query.includeInactive === "true" ? null : "ACTIVE",
    }),
    buildJobsAsOfView(prisma, {
      companyId,
      asOfDate,
      statusFilter: request.query.includeInactive === "true" ? null : "ACTIVE",
    }),
  ]);
  return success(reply, { asOfDate, departments, positions, jobs });
};

export const structuralAsOfEntity = async (request, reply) => {
  const { companyId, entityType, entityId } = request.params;
  const asOfDate = toDateOnly(request.query.asOfDate ?? new Date());
  const prisma = request.server.prisma;
  let data = null;
  if (entityType === "department") {
    data = await resolveDepartmentAsOf(prisma, {
      companyId,
      departmentId: entityId,
      asOfDate,
    });
  } else if (entityType === "position") {
    data = await resolvePositionAsOf(prisma, {
      companyId,
      positionId: entityId,
      asOfDate,
    });
  } else if (entityType === "job") {
    data = await resolveJobAsOf(prisma, {
      companyId,
      jobId: entityId,
      asOfDate,
    });
  }
  return success(reply, { asOfDate, entityType, entityId, data });
};