import { createError } from "../../errors/error.js";

const mutableProfileStatuses = new Set(["DRAFT", "PENDING_APPROVAL"]);
const approvableProfileStatuses = new Set(["DRAFT", "PENDING_APPROVAL", "ACTIVE"]);
const frozenProfileStatuses = new Set(["SUPERSEDED", "ARCHIVED"]);

const editableDefinitionStatuses = new Set(["DRAFT", "PENDING_APPROVAL"]);

export const assertManagerOwnedGoalProfile = (profile) => {
  if (profile?.contentSource !== "MANAGER") {
    throw createError(
      "مدیریت اهداف عملکرد فقط روی پروفایل مدیر مجاز است",
      409,
      "GOAL_PROFILE_SOURCE_FORBIDDEN",
    );
  }
};

export const assertMutableEntityProfile = (profile, options = {}) => {
  if (!profile) {
    throw createError("پروفایل سازمانی پیدا نشد", 404, "ENTITY_PROFILE_NOT_FOUND");
  }

  if (frozenProfileStatuses.has(profile.status)) {
    throw createError(
      "تعریف هدف روی نسخه منقضی یا بایگانی‌شده پروفایل مجاز نیست",
      409,
      "ENTITY_PROFILE_FROZEN",
    );
  }

  if (options.allowActiveProfile && profile.status === "ACTIVE") {
    return;
  }

  if (!mutableProfileStatuses.has(profile.status)) {
    throw createError(
      "تعریف هدف فقط روی نسخه پیش‌نویس یا در انتظار تأیید قابل ویرایش است",
      409,
      "ENTITY_PROFILE_NOT_WRITABLE",
    );
  }
};

/** @deprecated name — alias for mutable profile checks */
export const assertWritableEntityProfile = assertMutableEntityProfile;

export const assertApprovableEntityProfile = (profile) => {
  if (!profile) {
    throw createError("پروفایل سازمانی پیدا نشد", 404, "ENTITY_PROFILE_NOT_FOUND");
  }

  if (frozenProfileStatuses.has(profile.status)) {
    throw createError(
      "تأیید تعریف هدف روی نسخه منقضی یا بایگانی‌شده پروفایل مجاز نیست",
      409,
      "ENTITY_PROFILE_FROZEN",
    );
  }

  if (!approvableProfileStatuses.has(profile.status)) {
    throw createError(
      "وضعیت فعلی پروفایل اجازه تأیید تعریف هدف را نمی‌دهد",
      409,
      "ENTITY_PROFILE_NOT_APPROVABLE",
    );
  }
};

export const assertEditableGoalDefinition = (definition, options = {}) => {
  if (!definition) {
    throw createError("تعریف هدف پیدا نشد", 404, "GOAL_DEFINITION_NOT_FOUND");
  }

  if (options.allowActiveDefinition && definition.status === "ACTIVE") {
    return;
  }

  if (!editableDefinitionStatuses.has(definition.status)) {
    throw createError(
      "این تعریف هدف در وضعیت فعلی قابل ویرایش نیست",
      409,
      "GOAL_DEFINITION_NOT_EDITABLE",
    );
  }
};

export const assertDistinctAlignmentEnds = (fromDefinitionId, toDefinitionId) => {
  if (fromDefinitionId === toDefinitionId) {
    throw createError(
      "ارتباط هدف نمی‌تواند بین یک تعریف و خودش باشد",
      400,
      "GOAL_ALIGNMENT_SELF_REFERENCE",
    );
  }
};

export const wouldCreateAlignmentCycle = (edges, fromDefinitionId, toDefinitionId) => {
  const adjacency = new Map();

  for (const edge of edges) {
    if (!adjacency.has(edge.fromDefinitionId)) {
      adjacency.set(edge.fromDefinitionId, []);
    }
    adjacency.get(edge.fromDefinitionId).push(edge.toDefinitionId);
  }

  if (!adjacency.has(fromDefinitionId)) {
    adjacency.set(fromDefinitionId, []);
  }
  adjacency.get(fromDefinitionId).push(toDefinitionId);

  const visited = new Set();
  const stack = [toDefinitionId];

  while (stack.length) {
    const current = stack.pop();
    if (current === fromDefinitionId) {
      return true;
    }
    if (visited.has(current)) {
      continue;
    }
    visited.add(current);
    const next = adjacency.get(current) ?? [];
    stack.push(...next);
  }

  return false;
};
