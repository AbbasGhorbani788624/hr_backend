import { created, success } from "../../utils/response.js";
import {
  assertEvaluationAssignmentWrite,
  assertEvaluationCycleRead,
  assertEvaluationCycleWrite,
  assertEvaluationSnapshotCapture,
} from "./evaluation.authorization.js";
import {
  cancelEvaluationAssignment,
  createEvaluationAssignment,
  getEvaluationAssignment,
  patchEvaluationAssignment,
} from "./evaluation-assignment.service.js";
import {
  cancelEvaluationCycle,
  createEvaluationCycle,
  getEvaluationCycle,
  listEvaluationCycles,
  patchEvaluationCycle,
} from "./evaluation-cycle.service.js";
import { captureAssignmentProfileSnapshot } from "./evaluation-profile-snapshot.service.js";

export const listCycles = async (request, reply) => {
  const { companyId } = request.params;
  await assertEvaluationCycleRead(
    request.server.prisma,
    request.auth.userId,
    companyId,
  );
  const result = await listEvaluationCycles(request.server.prisma, {
    companyId,
    query: request.query,
  });
  return success(reply, result);
};

export const showCycle = async (request, reply) => {
  const { companyId, cycleId } = request.params;
  await assertEvaluationCycleRead(
    request.server.prisma,
    request.auth.userId,
    companyId,
  );
  const result = await getEvaluationCycle(request.server.prisma, {
    companyId,
    cycleId,
  });
  return success(reply, result);
};

export const patchCycle = async (request, reply) => {
  const { companyId, cycleId } = request.params;
  await assertEvaluationCycleWrite(
    request.server.prisma,
    request.auth.userId,
    companyId,
  );
  const result = await patchEvaluationCycle(request.server.prisma, {
    companyId,
    cycleId,
    userId: request.auth.userId,
    patch: request.body,
    ipAddress: request.ip,
  });
  return success(reply, result, "چرخه ارزیابی به‌روزرسانی شد");
};

export const cancelCycle = async (request, reply) => {
  const { companyId, cycleId } = request.params;
  await assertEvaluationCycleWrite(
    request.server.prisma,
    request.auth.userId,
    companyId,
  );
  const result = await cancelEvaluationCycle(request.server.prisma, {
    companyId,
    cycleId,
    userId: request.auth.userId,
    reason: request.body?.reason ?? null,
    ipAddress: request.ip,
  });
  return success(reply, result, "چرخه ارزیابی لغو شد");
};

export const createCycle = async (request, reply) => {
  const { companyId } = request.params;
  await assertEvaluationCycleWrite(
    request.server.prisma,
    request.auth.userId,
    companyId,
  );

  const result = await createEvaluationCycle(request.server.prisma, {
    companyId,
    actorUserId: request.auth.userId,
    payload: request.body,
  });

  return created(reply, result, "چرخه ارزیابی ایجاد شد");
};

export const createAssignment = async (request, reply) => {
  const { companyId, cycleId } = request.params;
  await assertEvaluationAssignmentWrite(
    request.server.prisma,
    request.auth.userId,
    companyId,
  );

  const result = await createEvaluationAssignment(request.server.prisma, {
    companyId,
    cycleId,
    actorUserId: request.auth.userId,
    payload: request.body,
  });

  return created(reply, result, "تخصیص ارزیابی ثبت شد");
};

export const captureProfileSnapshot = async (request, reply) => {
  const { companyId, assignmentId } = request.params;
  await assertEvaluationSnapshotCapture(
    request.server.prisma,
    request.auth.userId,
    companyId,
  );

  const result = await captureAssignmentProfileSnapshot(request.server.prisma, {
    companyId,
    assignmentId,
    actorUserId: request.auth.userId,
    asOfDate: request.query.asOfDate ?? null,
    force: request.query.force === true || request.query.force === "true",
    bootstrapGoals: request.query.bootstrapGoals !== false,
    allowNotApplicableSnapshot:
      request.query.allowNotApplicableSnapshot === true ||
      request.query.allowNotApplicableSnapshot === "true",
  });

  return success(reply, result, "Snapshot پروفایل ثبت شد");
};

export const patchAssignment = async (request, reply) => {
  const { companyId, assignmentId } = request.params;
  await assertEvaluationAssignmentWrite(
    request.server.prisma,
    request.auth.userId,
    companyId,
  );
  const result = await patchEvaluationAssignment(request.server.prisma, {
    companyId,
    assignmentId,
    userId: request.auth.userId,
    patch: request.body,
    ipAddress: request.ip,
  });
  return success(reply, result, "تخصیص ارزیابی به‌روزرسانی شد");
};

export const cancelAssignment = async (request, reply) => {
  const { companyId, assignmentId } = request.params;
  await assertEvaluationAssignmentWrite(
    request.server.prisma,
    request.auth.userId,
    companyId,
  );
  const result = await cancelEvaluationAssignment(request.server.prisma, {
    companyId,
    assignmentId,
    userId: request.auth.userId,
    reason: request.body?.reason ?? null,
    ipAddress: request.ip,
  });
  return success(reply, result, "تخصیص ارزیابی لغو شد");
};

export const showAssignment = async (request, reply) => {
  const { companyId, assignmentId } = request.params;
  const result = await getEvaluationAssignment(request.server.prisma, {
    companyId,
    assignmentId,
    actorUserId: request.auth.userId,
  });

  return success(reply, result, "تخصیص ارزیابی");
};