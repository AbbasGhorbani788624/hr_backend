import { createError } from "../../errors/error.js";
import { formatDate, parseDate } from "../../utils/dates.js";
import { normalizeNullableText } from "../../utils/text.js";
import { demoteOverlappingPrimaryJobAssignments } from "./assignment-primary.js";

const previousDateOnly = (isoDate) => {
  const date = parseDate(isoDate);
  date.setUTCDate(date.getUTCDate() - 1);
  return formatDate(date);
};

export const resolveJobChangeEndDate = (assignmentStartDate, effectiveDate) => {
  const start = formatDate(assignmentStartDate);
  if (!effectiveDate || effectiveDate <= start) {
    throw createError(
      "تاریخ مؤثر تغییر شغل باید بعد از تاریخ شروع این سابقه باشد",
      400,
      "INVALID_JOB_CHANGE_EFFECTIVE_DATE",
    );
  }
  const endDate = previousDateOnly(effectiveDate);
  if (endDate < start) {
    throw createError(
      "بازهٔ خاتمهٔ سابقه قبلی با تاریخ شروع آن سازگار نیست",
      400,
      "INVALID_JOB_CHANGE_DATE_RANGE",
    );
  }
  return endDate;
};

export const ensureActiveJobInCompany = async (tx, companyId, jobId) => {
  const job = await tx.job.findFirst({
    where: { id: jobId, companyId, status: "ACTIVE" },
    select: { id: true },
  });

  if (!job) {
    throw createError(
      "شغل انتخاب‌شده پیدا نشد یا فعال نیست",
      400,
      "INVALID_JOB",
    );
  }

  return job;
};

export const assertActiveCareerPathBetweenJobs = async (
  tx,
  companyId,
  fromJobId,
  toJobId,
) => {
  const path = await tx.jobCareerPath.findFirst({
    where: {
      companyId,
      fromJobId,
      toJobId,
      status: "ACTIVE",
    },
    select: { id: true },
  });

  if (!path) {
    throw createError(
      "برای تغییر به این شغل، مسیر شغلی فعالی از شغل فعلی تعریف نشده است",
      409,
      "JOB_CHANGE_CAREER_PATH_REQUIRED",
    );
  }
};

const activeAssignmentSelect = {
  id: true,
  jobId: true,
  status: true,
  startDate: true,
  endDate: true,
  isPrimary: true,
};

/**
 * Ends the active assignment and opens a new one. Caller must run inside a transaction
 * after locking the employee row.
 */
export const applyEmployeeJobChange = async (
  tx,
  {
    companyId,
    employeeId,
    assignmentId,
    newJobId,
    effectiveDate,
    isPrimary = false,
    proficiencyLevel = null,
    description = null,
  },
) => {
  const current = await tx.employeeJobAssignment.findFirst({
    where: {
      id: assignmentId,
      companyId,
      employeeId,
    },
    select: activeAssignmentSelect,
  });

  if (!current) {
    throw createError("سابقه شغلی پیدا نشد", 404, "JOB_ASSIGNMENT_NOT_FOUND");
  }

  if (current.status !== "ACTIVE") {
    throw createError(
      "فقط سابقهٔ شغلی فعال را می‌توان با تغییر شغل خاتمه داد",
      409,
      "JOB_ASSIGNMENT_NOT_ACTIVE_FOR_CHANGE",
    );
  }

  if (newJobId === current.jobId) {
    throw createError(
      "شغل مقصد باید با شغل فعلی متفاوت باشد",
      409,
      "JOB_CHANGE_SAME_JOB",
    );
  }

  await ensureActiveJobInCompany(tx, companyId, newJobId);
  await assertActiveCareerPathBetweenJobs(
    tx,
    companyId,
    current.jobId,
    newJobId,
  );

  const previousEndDate = resolveJobChangeEndDate(
    current.startDate,
    effectiveDate,
  );

  await tx.employeeJobAssignment.update({
    where: { id: current.id },
    data: {
      status: "INACTIVE",
      endDate: parseDate(previousEndDate),
      isPrimary: false,
    },
  });

  const newStartDate = parseDate(effectiveDate);
  const newState = {
    startDate: newStartDate,
    endDate: null,
    status: "ACTIVE",
    isPrimary,
  };

  if (isPrimary) {
    await demoteOverlappingPrimaryJobAssignments(
      tx,
      { companyId, employeeId },
      newState,
    );
  }

  const created = await tx.employeeJobAssignment.create({
    data: {
      companyId,
      employeeId,
      jobId: newJobId,
      isPrimary: newState.isPrimary,
      proficiencyLevel,
      startDate: newState.startDate,
      endDate: null,
      status: "ACTIVE",
      description: normalizeNullableText(description),
    },
    select: { id: true },
  });

  return {
    previousAssignmentId: current.id,
    newAssignmentId: created.id,
  };
};

export const findActiveJobAssignmentWithDifferentJob = async (
  tx,
  companyId,
  employeeId,
  jobId,
) => {
  return tx.employeeJobAssignment.findFirst({
    where: {
      companyId,
      employeeId,
      status: "ACTIVE",
      jobId: { not: jobId },
    },
    select: { id: true, jobId: true },
  });
};