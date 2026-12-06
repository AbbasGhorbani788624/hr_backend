import { created, success } from "../../utils/response.js";
import { assertEntityProfileCreateActor } from "../goal-definitions/goal-definition.authorization.js";
import { createDraftEntityProfile } from "./entity-profile.service.js";
import {
  applyCompetencyProfile,
  compareProfileCompetencyVersions,
  listEntityProfilesForOwner,
  listJunctionLinesByProfile,
  rejectCompetencyProfile,
  replaceCompetencyLinesForProfile,
  submitCompetencySection,
} from "./competency-profile.service.js";

const actorUserId = (request) => request.auth.userId;

export const createProfile = async (request, reply) => {
  const { scope, ...owner } = request.body;
  const companyId = request.params.companyId;
  const userId = actorUserId(request);

  await request.server.prisma.$transaction(async (tx) => {
    await assertEntityProfileCreateActor(tx, {
      userId,
      companyId,
      scope,
      owner,
    });
  });

  const result = await createDraftEntityProfile(request.server.prisma, {
    companyId: request.params.companyId,
    scope,
    owner,
    createdById: actorUserId(request),
    version: request.body.version,
    effectiveFrom: request.body.effectiveFrom ?? null,
    effectiveTo: request.body.effectiveTo ?? null,
  });

  return created(reply, result, "نسخه پیش‌نویس پروفایل ایجاد شد");
};

export const listProfiles = async (request, reply) => {
  const { scope, departmentId, positionId, jobId, employeeId, contentSource } =
    request.query;
  const result = await listEntityProfilesForOwner(request.server.prisma, {
    companyId: request.params.companyId,
    scope,
    owner: { departmentId, positionId, jobId, employeeId },
    contentSource,
    actorUserId: actorUserId(request),
  });

  return success(reply, result);
};

export const listCompetencyLines = async (request, reply) => {
  const result = await listJunctionLinesByProfile(request.server.prisma, {
    companyId: request.params.companyId,
    profileId: request.params.profileId,
    actorUserId: actorUserId(request),
  });

  return success(reply, result);
};

export const replaceCompetencyLines = async (request, reply) => {
  const result = await replaceCompetencyLinesForProfile(request.server.prisma, {
    companyId: request.params.companyId,
    profileId: request.params.profileId,
    lines: request.body.competencies,
    actorUserId: actorUserId(request),
  });

  return success(reply, result, "خطوط شایستگی پیش‌نویس به‌روزرسانی شد");
};

export const submitCompetency = async (request, reply) => {
  const result = await submitCompetencySection(request.server.prisma, {
    companyId: request.params.companyId,
    profileId: request.params.profileId,
    actorUserId: actorUserId(request),
  });

  return success(reply, result, "بخش شایستگی برای تأیید ارسال شد");
};

export const rejectCompetency = async (request, reply) => {
  const result = await rejectCompetencyProfile(request.server.prisma, {
    companyId: request.params.companyId,
    profileId: request.params.profileId,
    actorUserId: actorUserId(request),
  });

  return success(reply, result, "نسخه شایستگی رد شد");
};

export const applyProfile = async (request, reply) => {
  const result = await applyCompetencyProfile(request.server.prisma, {
    companyId: request.params.companyId,
    profileId: request.params.profileId,
    approvedById: actorUserId(request),
    aiRunId: request.body?.aiRunId ?? null,
    actorUserId: actorUserId(request),
  });

  return success(reply, result, "نسخه شایستگی با موفقیت اعمال شد");
};

export const compareProfiles = async (request, reply) => {
  const result = await compareProfileCompetencyVersions(request.server.prisma, {
    companyId: request.params.companyId,
    leftProfileId: request.query.left,
    rightProfileId: request.query.right,
    actorUserId: actorUserId(request),
  });

  return success(reply, result);
};