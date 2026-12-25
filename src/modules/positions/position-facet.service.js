import { createError } from "../../errors/error.js";
import { hasOwn } from "../../utils/object.js";
import { normalizeNullableText, normalizeText } from "../../utils/text.js";
import {
  closePositionFacetInterval,
  seedPositionFacetIntervals,
  syncPositionAuthorityInterval,
  syncPositionConditionInterval,
  syncPositionResponsibilityInterval,
} from "../org-structure-temporal/position-facet-intervals.service.js";

const assertPositionInCompany = async (tx, companyId, positionId) => {
  const position = await tx.position.findFirst({
    where: { id: positionId, companyId },
    select: { id: true, companyId: true, status: true },
  });
  if (!position) {
    throw createError("پست سازمانی پیدا نشد", 404, "POSITION_NOT_FOUND");
  }
  return position;
};

const facetEffectiveFrom = (input) =>
  input?.facetEffectiveFrom ?? input?.structuralEffectiveFrom ?? null;

// ——— Responsibilities ———

const responsibilitySelect = {
  id: true,
  positionId: true,
  title: true,
  description: true,
  importance: true,
  expectedResult: true,
  measurementMethod: true,
  weight: true,
  status: true,
};

export const listPositionResponsibilities = async (prisma, companyId, positionId) => {
  await assertPositionInCompany(prisma, companyId, positionId);
  return prisma.positionResponsibility.findMany({
    where: { positionId },
    orderBy: [{ status: "asc" }, { title: "asc" }],
    select: responsibilitySelect,
  });
};

export const createPositionResponsibility = async (
  prisma,
  companyId,
  positionId,
  input,
) =>
  prisma.$transaction(async (tx) => {
    await assertPositionInCompany(tx, companyId, positionId);
    const title = normalizeText(input.title);
    if (!title) {
      throw createError("عنوان مسئولیت الزامی است", 400, "INVALID_RESPONSIBILITY_TITLE");
    }
    const created = await tx.positionResponsibility.create({
      data: {
        positionId,
        title,
        description: normalizeNullableText(input.description),
        importance: input.importance ?? "MEDIUM",
        expectedResult: normalizeNullableText(input.expectedResult),
        measurementMethod: normalizeNullableText(input.measurementMethod),
        weight: input.weight ?? null,
        status: "ACTIVE",
      },
      select: responsibilitySelect,
    });
    await syncPositionResponsibilityInterval(tx, {
      companyId,
      responsibility: created,
      effectiveFrom: facetEffectiveFrom(input),
    });
    return created;
  });

export const updatePositionResponsibility = async (
  prisma,
  companyId,
  positionId,
  responsibilityId,
  input,
) =>
  prisma.$transaction(async (tx) => {
    await assertPositionInCompany(tx, companyId, positionId);
    const existing = await tx.positionResponsibility.findFirst({
      where: { id: responsibilityId, positionId },
      select: responsibilitySelect,
    });
    if (!existing) {
      throw createError("مسئولیت پست پیدا نشد", 404, "POSITION_RESPONSIBILITY_NOT_FOUND");
    }
    const data = {};
    if (hasOwn(input, "title")) {
      data.title = normalizeText(input.title);
    }
    if (hasOwn(input, "description")) {
      data.description = normalizeNullableText(input.description);
    }
    if (hasOwn(input, "importance")) {
      data.importance = input.importance;
    }
    if (hasOwn(input, "expectedResult")) {
      data.expectedResult = normalizeNullableText(input.expectedResult);
    }
    if (hasOwn(input, "measurementMethod")) {
      data.measurementMethod = normalizeNullableText(input.measurementMethod);
    }
    if (hasOwn(input, "weight")) {
      data.weight = input.weight;
    }
    if (hasOwn(input, "status")) {
      data.status = input.status;
    }
    const updated = await tx.positionResponsibility.update({
      where: { id: responsibilityId },
      data,
      select: responsibilitySelect,
    });
    await syncPositionResponsibilityInterval(tx, {
      companyId,
      responsibility: updated,
      effectiveFrom: facetEffectiveFrom(input),
    });
    return updated;
  });

export const deactivatePositionResponsibility = async (
  prisma,
  companyId,
  positionId,
  responsibilityId,
  input = {},
) =>
  updatePositionResponsibility(prisma, companyId, positionId, responsibilityId, {
    status: "INACTIVE",
    facetEffectiveFrom: facetEffectiveFrom(input),
  });

// ——— Authorities ———

const authoritySelect = {
  id: true,
  positionId: true,
  title: true,
  description: true,
  authorityType: true,
  limitValue: true,
  status: true,
};

export const listPositionAuthorities = async (prisma, companyId, positionId) => {
  await assertPositionInCompany(prisma, companyId, positionId);
  return prisma.positionAuthority.findMany({
    where: { positionId },
    orderBy: [{ status: "asc" }, { title: "asc" }],
    select: authoritySelect,
  });
};

export const createPositionAuthority = async (prisma, companyId, positionId, input) =>
  prisma.$transaction(async (tx) => {
    await assertPositionInCompany(tx, companyId, positionId);
    const title = normalizeText(input.title);
    if (!title) {
      throw createError("عنوان اختیار الزامی است", 400, "INVALID_AUTHORITY_TITLE");
    }
    if (!input.authorityType) {
      throw createError("نوع اختیار الزامی است", 400, "INVALID_AUTHORITY_TYPE");
    }
    const created = await tx.positionAuthority.create({
      data: {
        positionId,
        title,
        description: normalizeNullableText(input.description),
        authorityType: input.authorityType,
        limitValue: input.limitValue ?? null,
        status: "ACTIVE",
      },
      select: authoritySelect,
    });
    await syncPositionAuthorityInterval(tx, {
      companyId,
      authority: created,
      effectiveFrom: facetEffectiveFrom(input),
    });
    return created;
  });

export const updatePositionAuthority = async (
  prisma,
  companyId,
  positionId,
  authorityId,
  input,
) =>
  prisma.$transaction(async (tx) => {
    await assertPositionInCompany(tx, companyId, positionId);
    const existing = await tx.positionAuthority.findFirst({
      where: { id: authorityId, positionId },
      select: authoritySelect,
    });
    if (!existing) {
      throw createError("اختیار پست پیدا نشد", 404, "POSITION_AUTHORITY_NOT_FOUND");
    }
    const data = {};
    if (hasOwn(input, "title")) {
      data.title = normalizeText(input.title);
    }
    if (hasOwn(input, "description")) {
      data.description = normalizeNullableText(input.description);
    }
    if (hasOwn(input, "authorityType")) {
      data.authorityType = input.authorityType;
    }
    if (hasOwn(input, "limitValue")) {
      data.limitValue = input.limitValue;
    }
    if (hasOwn(input, "status")) {
      data.status = input.status;
    }
    const updated = await tx.positionAuthority.update({
      where: { id: authorityId },
      data,
      select: authoritySelect,
    });
    await syncPositionAuthorityInterval(tx, {
      companyId,
      authority: updated,
      effectiveFrom: facetEffectiveFrom(input),
    });
    return updated;
  });

export const deactivatePositionAuthority = async (
  prisma,
  companyId,
  positionId,
  authorityId,
  input = {},
) =>
  updatePositionAuthority(prisma, companyId, positionId, authorityId, {
    status: "INACTIVE",
    facetEffectiveFrom: facetEffectiveFrom(input),
  });

// ——— Conditions (بدون status در مدل جاری؛ حذف = بستن بازه + حذف ردیف) ———

const conditionSelect = {
  id: true,
  positionId: true,
  conditionType: true,
  title: true,
  description: true,
  minimumValue: true,
  isMandatory: true,
  priority: true,
};

export const listPositionConditions = async (prisma, companyId, positionId) => {
  await assertPositionInCompany(prisma, companyId, positionId);
  return prisma.positionCondition.findMany({
    where: { positionId },
    orderBy: [{ priority: "asc" }, { title: "asc" }],
    select: conditionSelect,
  });
};

export const createPositionCondition = async (prisma, companyId, positionId, input) =>
  prisma.$transaction(async (tx) => {
    await assertPositionInCompany(tx, companyId, positionId);
    const title = normalizeText(input.title);
    if (!title) {
      throw createError("عنوان شرط احراز الزامی است", 400, "INVALID_CONDITION_TITLE");
    }
    if (!input.conditionType) {
      throw createError("نوع شرط الزامی است", 400, "INVALID_CONDITION_TYPE");
    }
    const created = await tx.positionCondition.create({
      data: {
        positionId,
        conditionType: input.conditionType,
        title,
        description: normalizeNullableText(input.description),
        minimumValue: normalizeNullableText(input.minimumValue),
        isMandatory: input.isMandatory !== false,
        priority: input.priority ?? null,
      },
      select: conditionSelect,
    });
    await syncPositionConditionInterval(tx, {
      companyId,
      condition: created,
      effectiveFrom: facetEffectiveFrom(input),
    });
    return created;
  });

export const updatePositionCondition = async (
  prisma,
  companyId,
  positionId,
  conditionId,
  input,
) =>
  prisma.$transaction(async (tx) => {
    await assertPositionInCompany(tx, companyId, positionId);
    const existing = await tx.positionCondition.findFirst({
      where: { id: conditionId, positionId },
      select: conditionSelect,
    });
    if (!existing) {
      throw createError("شرط احراز پست پیدا نشد", 404, "POSITION_CONDITION_NOT_FOUND");
    }
    const data = {};
    if (hasOwn(input, "conditionType")) {
      data.conditionType = input.conditionType;
    }
    if (hasOwn(input, "title")) {
      data.title = normalizeText(input.title);
    }
    if (hasOwn(input, "description")) {
      data.description = normalizeNullableText(input.description);
    }
    if (hasOwn(input, "minimumValue")) {
      data.minimumValue = normalizeNullableText(input.minimumValue);
    }
    if (hasOwn(input, "isMandatory")) {
      data.isMandatory = input.isMandatory === true;
    }
    if (hasOwn(input, "priority")) {
      data.priority = input.priority;
    }
    const updated = await tx.positionCondition.update({
      where: { id: conditionId },
      data,
      select: conditionSelect,
    });
    await syncPositionConditionInterval(tx, {
      companyId,
      condition: updated,
      effectiveFrom: facetEffectiveFrom(input),
    });
    return updated;
  });

export const deletePositionCondition = async (
  prisma,
  companyId,
  positionId,
  conditionId,
  input = {},
) =>
  prisma.$transaction(async (tx) => {
    await assertPositionInCompany(tx, companyId, positionId);
    const existing = await tx.positionCondition.findFirst({
      where: { id: conditionId, positionId },
      select: conditionSelect,
    });
    if (!existing) {
      throw createError("شرط احراز پست پیدا نشد", 404, "POSITION_CONDITION_NOT_FOUND");
    }
    await closePositionFacetInterval(tx, {
      delegate: "positionConditionInterval",
      entityIdField: "conditionId",
      entityId: conditionId,
      companyId,
      effectiveFrom: facetEffectiveFrom(input),
    });
    await tx.positionCondition.delete({ where: { id: conditionId } });
    return { id: conditionId, deleted: true };
  });

export { seedPositionFacetIntervals };