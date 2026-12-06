import { success } from "../../utils/response.js";
import {
  getEmployeeOrgPlacement,
  getSelfOrgPlacement,
  getSelfOrgSummary,
  getSelfAssignedProfileContent,
  getSelfProfileResolution,
} from "./person-profile-insights.service.js";
import {
  getEmployeeUnifiedCompetencyAssessment,
  getSelfUnifiedCompetencyAssessment,
} from "./person-profile-competency-unified.service.js";

const defaultAsOfDate = () => new Date().toISOString().slice(0, 10);

export const orgSummary = async (request, reply) => {
  const asOfDate = request.query.asOfDate ?? defaultAsOfDate();
  const result = await getSelfOrgSummary(request.server.prisma, {
    userId: request.auth.userId,
    asOfDate,
  });
  return success(reply, result, "خلاصه سازمانی شما");
};

export const profileResolution = async (request, reply) => {
  const asOfDate = request.query.asOfDate ?? defaultAsOfDate();
  const result = await getSelfProfileResolution(request.server.prisma, {
    userId: request.auth.userId,
    asOfDate,
  });
  return success(reply, result, "برآیند پروفایل شما محاسبه شد");
};

export const assignedProfileContent = async (request, reply) => {
  const asOfDate = request.query.asOfDate ?? defaultAsOfDate();
  const result = await getSelfAssignedProfileContent(request.server.prisma, {
    userId: request.auth.userId,
    asOfDate,
  });
  return success(reply, result, "عملکرد و شایستگی‌های مرتبط با پروفایل شما");
};

export const orgPlacement = async (request, reply) => {
  const asOfDate = request.query.asOfDate ?? defaultAsOfDate();
  const result = await getSelfOrgPlacement(request.server.prisma, {
    userId: request.auth.userId,
    asOfDate,
  });
  return success(reply, result, "جایگاه سازمانی شما");
};

export const unifiedCompetencyAssessment = async (request, reply) => {
  const asOfDate = request.query.asOfDate ?? defaultAsOfDate();
  const result = await getSelfUnifiedCompetencyAssessment(
    request.server.prisma,
    {
      userId: request.auth.userId,
      asOfDate,
    },
  );
  return success(reply, result, "نمای یکپارچه شایستگی آماده شد");
};