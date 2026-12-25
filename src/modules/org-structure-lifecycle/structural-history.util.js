/**
 * تشخیص اینکه آیا موجودیت ساختاری سوابق بازه‌ای (غیر از ایجاد اولیهٔ خالص) دارد یا نه.
 */
export const assessStructuralIntervalHistory = async (
  tx,
  delegate,
  { companyId, entityIdField, entityId },
) => {
  const where = { companyId, [entityIdField]: entityId };
  const [total, closed] = await Promise.all([
    tx[delegate].count({ where }),
    tx[delegate].count({
      where: { ...where, validTo: { not: null } },
    }),
  ]);
  const pristine = total <= 1 && closed === 0;
  return {
    total,
    closed,
    pristine,
    hasStructuralHistory: !pristine,
  };
};

export const STRUCTURAL_INTERVAL_MODELS = {
  department: {
    delegate: "departmentStructureInterval",
    entityIdField: "departmentId",
  },
  position: {
    delegate: "positionStructureInterval",
    entityIdField: "positionId",
  },
  job: {
    delegate: "jobStructureInterval",
    entityIdField: "jobId",
  },
  jobFamily: {
    delegate: "jobFamilyStructureInterval",
    entityIdField: "jobFamilyId",
  },
  jobLevel: {
    delegate: "jobLevelStructureInterval",
    entityIdField: "jobLevelId",
  },
  orgLevel: {
    delegate: "departmentOrganizationalLevelInterval",
    entityIdField: "levelId",
  },
};

export const assessEntityStructuralHistory = async (tx, kind, companyId, entityId) => {
  const spec = STRUCTURAL_INTERVAL_MODELS[kind];
  if (!spec) {
    throw new Error(`Unknown structural entity kind: ${kind}`);
  }
  return assessStructuralIntervalHistory(tx, spec.delegate, {
    companyId,
    entityIdField: spec.entityIdField,
    entityId,
  });
};