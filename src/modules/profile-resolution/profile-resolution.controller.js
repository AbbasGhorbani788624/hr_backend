import { success } from "../../utils/response.js";
import {
  compareEmployeeProfileOrgAlignment,
  resolveEmployeeProfile,
} from "./profile-resolution.service.js";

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