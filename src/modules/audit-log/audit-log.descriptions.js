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
  EMPLOYEE_COMPETENCY_REJECTED: () => "ارزیابی شایستگی کارمند رد شد",
  EVALUATION_CYCLE_CREATED: () => "دوره مدیریت عملکرد ایجاد شد",
  EVALUATION_CYCLE_UPDATED: () => "دوره مدیریت عملکرد به‌روزرسانی شد",
  EVALUATION_CYCLE_ACTIVATED: () => "دوره مدیریت عملکرد فعال شد",
  EVALUATION_ASSIGNMENT_CREATED: () => "تخصیص ارزیابی ایجاد شد",
  EVALUATION_ASSIGNMENT_UPDATED: () => "تخصیص ارزیابی به‌روزرسانی شد",
  EVALUATION_FORM_TEMPLATE_CREATED: () => "قالب فرم ارزیابی ایجاد شد",
  EVALUATION_FORM_TEMPLATE_UPDATED: () => "قالب فرم ارزیابی به‌روزرسانی شد",
  EVALUATION_FORM_TEMPLATE_QUESTIONS_UPDATED: () => "سؤالات قالب فرم ارزیابی به‌روزرسانی شد",
  EVALUATION_FORM_TEMPLATE_PUBLISHED: () => "قالب فرم ارزیابی منتشر شد",
  EVALUATION_FORM_TEMPLATE_ARCHIVED: () => "قالب فرم ارزیابی آرشیو شد",
  EVALUATION_FORM_TEMPLATE_DELETED: () => "پیش‌نویس استفاده‌نشدهٔ قالب ارزیابی حذف شد",
  EVALUATION_FORM_TEMPLATE_VERSION_CREATED: () => "نسخهٔ جدید قالب ارزیابی ساخته شد",
  EVALUATION_GOALS_AI_SUGGESTED: () => "پیشنهاد AI اهداف دوره مدیریت عملکرد ثبت شد",
  EVALUATION_GOALS_UPDATED: () => "اهداف دوره مدیریت عملکرد به‌روزرسانی شد",
  EVALUATION_GOALS_SUBMITTED_FOR_AGREEMENT: () => "اهداف برای توافق ارسال شد",
  EVALUATION_GOALS_APPROVED_BY_EVALUATEE: () => "ارزیابی‌شونده اهداف را تأیید کرد",
  EVALUATION_GOALS_APPROVED_BY_EVALUATOR: () => "ارزیاب اهداف را تأیید کرد",
  EVALUATION_GOALS_LOCKED: () => "اهداف دوره قفل شد",
  EVALUATION_ASSIGNMENT_CLOSED_INITIAL_EXPIRED: () =>
    "تخصیص به‌دلیل انقضای مرحله اولیه بسته شد",
  EVALUATION_INITIAL_PHASE_COMPLETED: () => "مرحله اولیه تکمیل و انتقال به حین دوره",
  EVALUATION_INITIAL_PHASE_EXPIRED_ADVANCED_TO_DURING: () =>
    "پایان مهلت مرحله آغاز دوره؛ انتقال به حین دوره پس از توافق اهداف",
  EVALUATION_SELF_ASSESSMENT_FORM_GENERATED: () => "فرم خودارزیابی اولیه تولید شد",
  EVALUATION_SELF_ASSESSMENT_SUBMITTED: () => "خودارزیابی اولیه ارسال شد",
  EVALUATION_INTERACTION_CREATED: () => "یادداشت تعامل حین دوره ثبت شد",
  EVALUATION_EVIDENCE_CREATED: () => "شاهد ارزیابی ثبت شد",
  EVALUATION_DURING_PHASE_CLOSED: () => "مرحله حین دوره بسته شد",
};

export const describeAuditEvent = (action) =>
  templates[action]?.() ?? `رویداد سازمانی: ${action}`;
