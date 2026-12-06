const templates = {
  EMPLOYEE_POSITION_ASSIGNMENT_CREATED: () => "انتساب پست کارمند ایجاد شد",
  EMPLOYEE_POSITION_ASSIGNMENT_UPDATED: () =>
    "انتساب پست کارمند به‌روزرسانی شد",
  EMPLOYEE_POSITION_ASSIGNMENT_ENDED: () => "انتساب پست کارمند پایان یافت",
  EMPLOYEE_JOB_ASSIGNMENT_CREATED: () => "انتساب شغل کارمند ایجاد شد",
  EMPLOYEE_JOB_ASSIGNMENT_UPDATED: () => "انتساب شغل کارمند به‌روزرسانی شد",
  EMPLOYEE_JOB_ASSIGNMENT_ENDED: () => "انتساب شغل کارمند پایان یافت",
  POSITION_ASSIGNMENT_CORRECTED: () => "انتساب پست اصلاح شد",
  POSITION_ASSIGNMENT_CANCELLED: () => "انتساب پست لغو شد",
  POSITION_ASSIGNMENT_DELETED: () => "انتساب پست حذف شد",
  POSITION_ASSIGNMENT_WORK_DEPARTMENT_UPDATED: () =>
    "واحد سازمانی انتساب پست به‌روزرسانی شد",
  POSITION_JOB_REQUIREMENT_CREATED: () => "ارتباط پست–شغل ایجاد شد",
  POSITION_JOB_REQUIREMENT_UPDATED: () => "ارتباط پست–شغل به‌روزرسانی شد",
  POSITION_JOB_REQUIREMENT_ENDED: () => "ارتباط پست–شغل پایان یافت",
  DEPARTMENT_COMPETENCY_PROPAGATION_CANCELLED: () =>
    "انتشار شایستگی واحد لغو شد",
  EVALUATION_CYCLE_UPDATED: () => "چرخه ارزیابی به‌روزرسانی شد",
  EVALUATION_CYCLE_CANCELLED: () => "چرخه ارزیابی لغو شد",
  EVALUATION_ASSIGNMENT_UPDATED: () => "تخصیص ارزیابی به‌روزرسانی شد",
  EVALUATION_ASSIGNMENT_CANCELLED: () => "تخصیص ارزیابی لغو شد",
  EVALUATION_SNAPSHOT_REPLACED: () => "Snapshot ارزیابی جایگزین شد",
  EMPLOYEE_COMPETENCY_REJECTED: () => "ارزیابی شایستگی کارمند رد شد",
};

export const describeAuditEvent = (action) =>
  templates[action]?.() ?? `رویداد سازمانی: ${action}`;
