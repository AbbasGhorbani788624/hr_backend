import { success } from "../../utils/response.js";
import {
  approveEmployeeCompetency,
  listEmployeeCompetencies,
  rejectEmployeeCompetency,
  upsertEmployeeCompetencyAssessment,
} from "./employee-competency.service.js";

export const list = async (request, reply) => {
  const result = await listEmployeeCompetencies(request.server.prisma, {
    userId: request.auth.userId,
    companyId: request.params.companyId,
    status: request.query.status,
    employeeId: request.query.employeeId,
    page: request.query.page ? Number(request.query.page) : 1,
    limit: request.query.limit ? Number(request.query.limit) : 50,
  });

  return success(reply, result, "فهرست شایستگی‌های ارزیابی‌شده");
};

export const assess = async (request, reply) => {
  const result = await upsertEmployeeCompetencyAssessment(request.server.prisma, {
    userId: request.auth.userId,
    companyId: request.params.companyId,
    employeeId: request.body.employeeId,
    competencyId: request.body.competencyId,
    currentLevelId: request.body.currentLevelId,
    source: request.body.source ?? "ASSESSMENT",
    evidence: request.body.evidence ?? null,
  });

  return success(reply, result, "ارزیابی شایستگی ثبت شد");
};

export const approve = async (request, reply) => {
  const result = await approveEmployeeCompetency(request.server.prisma, {
    userId: request.auth.userId,
    companyId: request.params.companyId,
    employeeCompetencyId: request.params.employeeCompetencyId,
  });

  return success(reply, result, "شایستگی کارمند تأیید شد");
};

export const reject = async (request, reply) => {
  const result = await rejectEmployeeCompetency(request.server.prisma, {
    userId: request.auth.userId,
    companyId: request.params.companyId,
    employeeCompetencyId: request.params.employeeCompetencyId,
    reason: request.body.reason?.trim(),
  });

  return success(reply, result, "رد ارزیابی ثبت شد");
};