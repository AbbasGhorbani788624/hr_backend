import { success } from "../../utils/response.js";
import {
  compareEmployeeProfileOrgAlignment,
  resolveEmployeeProfile,
} from "./profile-resolution.service.js";
import { getEmployeeUnifiedCompetencyAssessment } from "../person-profile/person-profile-competency-unified.service.js";
import { getEmployeeOrgPlacement } from "../person-profile/person-profile-insights.service.js";

export const resolveForEmployee = async (request, reply) => {
  const asOfDate =
    request.query.asOfDate ?? new Date().toISOString().slice(0, 10);

  const result = await resolveEmployeeProfile(request.server.prisma, {
    companyId: request.params.companyId,
    employeeId: request.params.employeeId,
    actorUserId: request.auth.userId,
    asOfDate,
  });

  return success(reply, result, "برآیند پروفایل کارمند محاسبه شد");
};

export const compareOrgAlignment = async (request, reply) => {
  const asOfDate =
    request.query.asOfDate ?? new Date().toISOString().slice(0, 10);

  const result = await compareEmployeeProfileOrgAlignment(request.server.prisma, {
    companyId: request.params.companyId,
    employeeId: request.params.employeeId,
    actorUserId: request.auth.userId,
    asOfDate,
  });

  return success(reply, result, "مقایسه پروفایل انسانی با تعاریف سازمانی");
};

export const orgPlacementForEmployee = async (request, reply) => {
  const asOfDate =
    request.query.asOfDate ?? new Date().toISOString().slice(0, 10);

  const result = await getEmployeeOrgPlacement(request.server.prisma, {
    userId: request.auth.userId,
    companyId: request.params.companyId,
    employeeId: request.params.employeeId,
    asOfDate,
  });

  return success(reply, result, "جایگاه سازمانی کارمند");
};

export const unifiedCompetencyAssessmentForEmployee = async (request, reply) => {
  const asOfDate =
    request.query.asOfDate ?? new Date().toISOString().slice(0, 10);

  const result = await getEmployeeUnifiedCompetencyAssessment(
    request.server.prisma,
    {
      userId: request.auth.userId,
      companyId: request.params.companyId,
      employeeId: request.params.employeeId,
      asOfDate,
    },
  );

  return success(reply, result, "نمای یکپارچه شایستگی کارمند آماده شد");
};