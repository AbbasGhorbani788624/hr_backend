import { formatDate } from "../../utils/dates.js";
import { resolveEmployeeProfile } from "../profile-resolution/profile-resolution.service.js";
import { assertProfileResolutionActor } from "../profile-resolution/profile-resolution.authorization.js";
import { getAuthenticatedEmployee } from "./personProfileContext.js";

const MANAGER_ASSESSMENT_SOURCES = new Set(["ASSESSMENT", "EXAM"]);

const scopeLabelFa = {
  COMPANY: "شرکت",
  DEPARTMENT: "واحد",
  POSITION: "پست",
  JOB: "شغل",
  EMPLOYEE: "کارمند",
};

const formatLevel = (levelRecord) => {
  if (!levelRecord || levelRecord.level == null) {
    return null;
  }
  return {
    levelId: levelRecord.id,
    rank: levelRecord.level,
    title: levelRecord.title ?? null,
  };
};

export const computeLevelGap = (actualRank, expectedRank) => {
  if (actualRank == null || expectedRank == null) {
    return null;
  }
  return actualRank - expectedRank;
};

export const mergeExpectedRows = (competencyRows) => {
  const byId = new Map();

  for (const row of competencyRows ?? []) {
    const competencyId = row.data?.competencyId;
    if (!competencyId) {
      continue;
    }

    const finalRank =
      row.provenance?.finalLevelRank ??
      row.provenance?.contributions?.find((c) => c.levelRank != null)?.levelRank ??
      null;

    const contributions = row.provenance?.contributions ?? [];
    const sources = contributions.map((c) => ({
      scope: c.scope,
      scopeLabel: scopeLabelFa[c.scope] ?? c.scope,
      levelRank: c.levelRank ?? null,
      importance: c.importance ?? null,
      weight: c.weight ?? null,
      sourceEntityId: c.sourceEntityId ?? null,
    }));

    const existing = byId.get(competencyId);
    if (!existing || (finalRank != null && existing.expected?.rank == null)) {
      byId.set(competencyId, {
        competencyId,
        competencyName: row.data.competencyName ?? null,
        importance: row.data.importance ?? row.data.weight ?? null,
        expected: {
          rank: finalRank,
          title: null,
          mergeRule: row.provenance?.mergeRule ?? null,
          sources,
        },
      });
    }
  }

  return byId;
};

const loadSelfAssessments = async (prisma, { companyId, employeeId }) => {
  const section = await prisma.profileSection.findFirst({
    where: {
      companyId,
      employeeId,
      subject: "PERSON",
      kind: "COMPETENCY",
      jobAssignmentId: null,
      positionAssignmentId: null,
    },
    select: {
      competencyEntries: {
        select: {
          competencyId: true,
          evidence: true,
          selfLevel: {
            select: { id: true, level: true, title: true },
          },
          competency: {
            select: {
              name: true,
              competencyType: true,
              category: { select: { name: true } },
            },
          },
        },
      },
    },
  });

  const map = new Map();
  for (const entry of section?.competencyEntries ?? []) {
    map.set(entry.competencyId, {
      competencyId: entry.competencyId,
      competencyName: entry.competency.name,
      categoryName: entry.competency.category?.name ?? null,
      competencyType: entry.competency.competencyType ?? null,
      self: formatLevel(entry.selfLevel),
      evidence: entry.evidence ?? null,
    });
  }
  return map;
};

const loadManagerAssessments = async (prisma, { companyId, employeeId }) => {
  const rows = await prisma.employeeCompetency.findMany({
    where: {
      companyId,
      employeeId,
      status: "APPROVED",
      source: { in: [...MANAGER_ASSESSMENT_SOURCES] },
    },
    select: {
      competencyId: true,
      assessmentDate: true,
      evidence: true,
      currentLevel: {
        select: { id: true, level: true, title: true },
      },
      competency: {
        select: {
          name: true,
          competencyType: true,
          category: { select: { name: true } },
        },
      },
      assessedBy: {
        select: {
          person: { select: { firstName: true, lastName: true } },
        },
      },
    },
  });

  const map = new Map();
  for (const row of rows) {
    const assessorName = row.assessedBy?.person
      ? [row.assessedBy.person.firstName, row.assessedBy.person.lastName]
          .filter(Boolean)
          .join(" ")
          .trim()
      : null;

    map.set(row.competencyId, {
      competencyId: row.competencyId,
      competencyName: row.competency.name,
      categoryName: row.competency.category?.name ?? null,
      competencyType: row.competency.competencyType ?? null,
      manager: formatLevel(row.currentLevel),
      evidence: row.evidence ?? null,
      assessmentDate: row.assessmentDate
        ? formatDate(row.assessmentDate)
        : null,
      assessorName: assessorName || null,
    });
  }
  return map;
};

const enrichExpectedTitles = async (prisma, expectedById) => {
  const ids = [...expectedById.keys()];
  if (ids.length === 0) {
    return;
  }

  const levels = await prisma.competencyLevel.findMany({
    where: {
      competencyId: { in: ids },
    },
    select: { competencyId: true, level: true, title: true },
  });

  const titleByCompetencyRank = new Map();
  for (const level of levels) {
    titleByCompetencyRank.set(
      `${level.competencyId}:${level.level}`,
      level.title,
    );
  }

  for (const item of expectedById.values()) {
    if (item.expected?.rank != null) {
      item.expected.title =
        titleByCompetencyRank.get(`${item.competencyId}:${item.expected.rank}`) ??
        null;
    }
  }
};

export const buildUnifiedCompetencyRows = async (
  prisma,
  { companyId, employeeId, asOfDate, actorUserId },
) => {
  const resolved = await resolveEmployeeProfile(prisma, {
    companyId,
    employeeId,
    actorUserId,
    asOfDate,
  });

  const expectedById = mergeExpectedRows(resolved.competencies);
  await enrichExpectedTitles(prisma, expectedById);

  const [selfById, managerById] = await Promise.all([
    loadSelfAssessments(prisma, { companyId, employeeId }),
    loadManagerAssessments(prisma, { companyId, employeeId }),
  ]);

  const allIds = new Set([
    ...expectedById.keys(),
    ...selfById.keys(),
    ...managerById.keys(),
  ]);

  const metaById = new Map();
  for (const id of allIds) {
    const selfMeta = selfById.get(id);
    const managerMeta = managerById.get(id);
    const expectedMeta = expectedById.get(id);
    metaById.set(id, {
      competencyName:
        expectedMeta?.competencyName ??
        selfMeta?.competencyName ??
        managerMeta?.competencyName ??
        null,
      categoryName:
        selfMeta?.categoryName ?? managerMeta?.categoryName ?? null,
      competencyType:
        selfMeta?.competencyType ?? managerMeta?.competencyType ?? null,
      importance: expectedMeta?.importance ?? null,
    });
  }

  const rows = [...allIds]
    .map((competencyId) => {
      const expectedMeta = expectedById.get(competencyId);
      const selfMeta = selfById.get(competencyId);
      const managerMeta = managerById.get(competencyId);
      const meta = metaById.get(competencyId);

      const expectedRank = expectedMeta?.expected?.rank ?? null;
      const selfRank = selfMeta?.self?.rank ?? null;
      const managerRank = managerMeta?.manager?.rank ?? null;

      return {
        competencyId,
        competencyName: meta.competencyName,
        categoryName: meta.categoryName,
        competencyType: meta.competencyType,
        importance: meta.importance,
        expected: expectedMeta?.expected?.rank != null
          ? {
              rank: expectedMeta.expected.rank,
              title: expectedMeta.expected.title,
              mergeRule: expectedMeta.expected.mergeRule,
              sources: expectedMeta.expected.sources,
            }
          : null,
        self: selfMeta?.self ?? null,
        selfEvidence: selfMeta?.evidence ?? null,
        manager: managerMeta?.manager ?? null,
        managerEvidence: managerMeta?.evidence ?? null,
        managerAssessmentDate: managerMeta?.assessmentDate ?? null,
        managerAssessorName: managerMeta?.assessorName ?? null,
        gaps: {
          selfMinusExpected: computeLevelGap(selfRank, expectedRank),
          managerMinusExpected: computeLevelGap(managerRank, expectedRank),
        },
        inOrgExpectations: Boolean(expectedMeta),
      };
    })
    .sort((a, b) =>
      (a.competencyName ?? "").localeCompare(b.competencyName ?? "", "fa"),
    );

  return {
    asOfDate: resolved.context?.asOfDate ?? asOfDate,
    employeeId,
    companyId,
    rows,
  };
};

export const getSelfUnifiedCompetencyAssessment = async (
  prisma,
  { userId, asOfDate },
) => {
  const { id: employeeId, companyId } = await getAuthenticatedEmployee(
    prisma,
    userId,
  );

  return buildUnifiedCompetencyRows(prisma, {
    companyId,
    employeeId,
    asOfDate,
    actorUserId: userId,
  });
};

export const getEmployeeUnifiedCompetencyAssessment = async (
  prisma,
  { userId, companyId, employeeId, asOfDate },
) => {
  await assertProfileResolutionActor(prisma, {
    userId,
    companyId,
    employeeId,
  });

  return buildUnifiedCompetencyRows(prisma, {
    companyId,
    employeeId,
    asOfDate,
    actorUserId: userId,
  });
};