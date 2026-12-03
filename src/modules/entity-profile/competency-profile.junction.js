export const JUNCTION_BY_SCOPE = {
  JOB: {
    delegate: "jobCompetency",
    ownerField: "jobId",
    levelField: "requiredLevelId",
    listSelect: null,
  },
  POSITION: {
    delegate: "positionCompetency",
    ownerField: "positionId",
    levelField: "requiredLevelId",
    listSelect: null,
  },
  COMPANY: {
    delegate: "companyCompetency",
    ownerField: "companyId",
    levelField: "expectedLevelId",
    listSelect: null,
  },
  DEPARTMENT: {
    delegate: "departmentCompetency",
    ownerField: "departmentId",
    levelField: "expectedLevelId",
    listSelect: null,
  },
  EMPLOYEE: {
    delegate: "personCompetency",
    ownerField: "employeeId",
    levelField: "expectedLevelId",
    listSelect: null,
  },
};

export const getJunctionConfig = (scope) => {
  const config = JUNCTION_BY_SCOPE[scope];
  if (!config) {
    throw new Error(`UNKNOWN_COMPETENCY_JUNCTION_SCOPE:${scope}`);
  }
  return config;
};

export const ownerFromProfile = (profile) => ({
  departmentId: profile.departmentId ?? null,
  positionId: profile.positionId ?? null,
  jobId: profile.jobId ?? null,
  employeeId: profile.employeeId ?? null,
});

export const ownerWhereFromProfile = (profile) => {
  switch (profile.scope) {
    case "COMPANY":
      return { companyId: profile.companyId };
    case "DEPARTMENT":
      return { companyId: profile.companyId, departmentId: profile.departmentId };
    case "POSITION":
      return { companyId: profile.companyId, positionId: profile.positionId };
    case "JOB":
      return { companyId: profile.companyId, jobId: profile.jobId };
    case "EMPLOYEE":
      return { companyId: profile.companyId, employeeId: profile.employeeId };
    default:
      throw new Error(`UNKNOWN_SCOPE:${profile.scope}`);
  }
};