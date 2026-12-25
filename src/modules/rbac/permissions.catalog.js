/**
 * Permission catalog (assignable vs system-only).
 * Authorization must use permission codes, not role names.
 */

export const PERMISSIONS = {
  DEPARTMENTS_READ: "departments.read",
  DEPARTMENTS_WRITE: "departments.write",
  DEPARTMENTS_MANAGER: "departments.manager",

  GOALS_DEFINITIONS_READ: "goals.definitions.read",
  GOALS_DEFINITIONS_WRITE: "goals.definitions.write",
  GOALS_DEFINITIONS_APPROVE: "goals.definitions.approve",
  GOALS_DEFINITIONS_DELETE: "goals.definitions.delete",
  GOALS_DEFINITIONS_ALIGNMENT: "goals.definitions.alignment",
  GOALS_DEFINITIONS_SCOPE_COMPANY: "goals.definitions.scope.company",
  GOALS_DEFINITIONS_SCOPE_JOB: "goals.definitions.scope.job",
  GOALS_DEFINITIONS_SCOPE_EMPLOYEE: "goals.definitions.scope.employee",

  COMPETENCIES_READ: "competencies.read",
  COMPETENCIES_WRITE: "competencies.write",
  COMPETENCY_PROPAGATION_READ: "competency.propagation.read",
  COMPETENCY_PROPAGATION_WRITE: "competency.propagation.write",
  COMPETENCY_EFFECTIVE_READ: "competency.effective.read",
  EMPLOYEES_READ: "employees.read",
  EMPLOYEES_WRITE: "employees.write",
  POSITIONS_READ: "positions.read",
  POSITIONS_WRITE: "positions.write",
  JOBS_READ: "jobs.read",
  JOBS_WRITE: "jobs.write",
  COMPETENCY_CATEGORIES_READ: "competency_categories.read",
  COMPETENCY_CATEGORIES_WRITE: "competency_categories.write",
  COMPANY_PROFILE_READ: "company_profile.read",
  COMPANY_PROFILE_WRITE: "company_profile.write",
  POSITION_ASSIGNMENTS_READ: "position_assignments.read",
  POSITION_ASSIGNMENTS_WRITE: "position_assignments.write",
  EMPLOYEE_COMPETENCIES_READ: "employee_competencies.read",
  EMPLOYEE_COMPETENCIES_APPROVE: "employee_competencies.approve",
  PROFILE_AI_COMPARE_READ: "profile.ai_compare.read",
  ORGANIZATION_AUDIT_READ: "organization.audit.read",
  ORG_STRUCTURE_VERSION_APPROVE: "org_structure.version.approve",
  ORG_STRUCTURE_VERSION_PUBLISH: "org_structure.version.publish",

  EVALUATION_CYCLES_READ: "evaluation.cycles.read",
  EVALUATION_CYCLES_WRITE: "evaluation.cycles.write",
  EVALUATION_ASSIGNMENTS_READ: "evaluation.assignments.read",
  EVALUATION_ASSIGNMENTS_WRITE: "evaluation.assignments.write",
  EVALUATION_TEMPLATES_READ: "evaluation.templates.read",
  EVALUATION_TEMPLATES_WRITE: "evaluation.templates.write",
  EVALUATION_PARTICIPATION_READ: "evaluation.participation.read",
  EVALUATION_PARTICIPATION_WRITE: "evaluation.participation.write",

  /** System-only: enforced via `assertCompanyAdmin`, not grantable to custom roles. */
  RBAC_ROLES_MANAGE: "rbac.roles.manage",
};

export const PERMISSION_CATALOG = [
  {
    code: PERMISSIONS.DEPARTMENTS_READ,
    module: "departments",
    action: "read",
    description: "مشاهده واحدهای سازمانی",
    assignable: true,
  },
  {
    code: PERMISSIONS.DEPARTMENTS_WRITE,
    module: "departments",
    action: "write",
    description: "ایجاد و ویرایش واحد سازمانی",
    assignable: true,
  },
  {
    code: PERMISSIONS.DEPARTMENTS_MANAGER,
    module: "departments",
    action: "manager",
    description: "تعیین پست مدیریتی واحد",
    assignable: true,
  },
  {
    code: PERMISSIONS.GOALS_DEFINITIONS_READ,
    module: "goals",
    action: "definitions.read",
    description: "مشاهده تعاریف هدف سازمانی",
    assignable: true,
  },
  {
    code: PERMISSIONS.GOALS_DEFINITIONS_WRITE,
    module: "goals",
    action: "definitions.write",
    description: "ویرایش پیش‌نویس تعریف هدف",
    assignable: true,
  },
  {
    code: PERMISSIONS.GOALS_DEFINITIONS_APPROVE,
    module: "goals",
    action: "definitions.approve",
    description: "تأیید تعریف هدف",
    assignable: true,
  },
  {
    code: PERMISSIONS.GOALS_DEFINITIONS_DELETE,
    module: "goals",
    action: "definitions.delete",
    description: "حذف تعریف هدف",
    assignable: true,
  },
  {
    code: PERMISSIONS.GOALS_DEFINITIONS_ALIGNMENT,
    module: "goals",
    action: "definitions.alignment",
    description: "مدیریت ارتباط تعاریف هدف",
    assignable: true,
  },
  {
    code: PERMISSIONS.GOALS_DEFINITIONS_SCOPE_COMPANY,
    module: "goals",
    action: "definitions.scope.company",
    description: "تعریف هدف در سطح شرکت",
    assignable: true,
  },
  {
    code: PERMISSIONS.GOALS_DEFINITIONS_SCOPE_JOB,
    module: "goals",
    action: "definitions.scope.job",
    description: "تعریف هدف در سطح شغل",
    assignable: true,
  },
  {
    code: PERMISSIONS.GOALS_DEFINITIONS_SCOPE_EMPLOYEE,
    module: "goals",
    action: "definitions.scope.employee",
    description: "تعریف هدف در سطح کارمند",
    assignable: true,
  },
  {
    code: PERMISSIONS.COMPETENCIES_READ,
    module: "competencies",
    action: "read",
    description: "مشاهده شایستگی‌های شرکت",
    assignable: true,
  },
  {
    code: PERMISSIONS.COMPETENCIES_WRITE,
    module: "competencies",
    action: "write",
    description: "ایجاد و ویرایش شایستگی‌های شرکت",
    assignable: true,
  },
  {
    code: PERMISSIONS.COMPETENCY_PROPAGATION_READ,
    module: "competency",
    action: "propagation.read",
    description: "مشاهده تخصیص شایستگی واحد به پست",
    assignable: true,
  },
  {
    code: PERMISSIONS.COMPETENCY_PROPAGATION_WRITE,
    module: "competency",
    action: "propagation.write",
    description: "مدیریت تخصیص شایستگی واحد به پست",
    assignable: true,
  },
  {
    code: PERMISSIONS.COMPETENCY_EFFECTIVE_READ,
    module: "competency",
    action: "effective.read",
    description: "مشاهده پروفایل شایستگی مؤثر",
    assignable: true,
  },
  {
    code: PERMISSIONS.EMPLOYEES_READ,
    module: "employees",
    action: "read",
    description: "مشاهده کارکنان شرکت",
    assignable: true,
  },
  {
    code: PERMISSIONS.EMPLOYEES_WRITE,
    module: "employees",
    action: "write",
    description: "ایجاد و ویرایش کارکنان",
    assignable: true,
  },
  {
    code: PERMISSIONS.POSITIONS_READ,
    module: "positions",
    action: "read",
    description: "مشاهده پست‌های سازمانی",
    assignable: true,
  },
  {
    code: PERMISSIONS.POSITIONS_WRITE,
    module: "positions",
    action: "write",
    description: "ایجاد و ویرایش پست‌های سازمانی",
    assignable: true,
  },
  {
    code: PERMISSIONS.JOBS_READ,
    module: "jobs",
    action: "read",
    description: "مشاهده مشاغل",
    assignable: true,
  },
  {
    code: PERMISSIONS.JOBS_WRITE,
    module: "jobs",
    action: "write",
    description: "ایجاد و ویرایش مشاغل",
    assignable: true,
  },
  {
    code: PERMISSIONS.COMPETENCY_CATEGORIES_READ,
    module: "competency_categories",
    action: "read",
    description: "مشاهده دسته‌بندی شایستگی",
    assignable: true,
  },
  {
    code: PERMISSIONS.COMPETENCY_CATEGORIES_WRITE,
    module: "competency_categories",
    action: "write",
    description: "ایجاد و ویرایش دسته‌بندی شایستگی",
    assignable: true,
  },
  {
    code: PERMISSIONS.COMPANY_PROFILE_READ,
    module: "company_profile",
    action: "read",
    description: "مشاهده پروفایل شرکت",
    assignable: true,
  },
  {
    code: PERMISSIONS.COMPANY_PROFILE_WRITE,
    module: "company_profile",
    action: "write",
    description: "ویرایش پروفایل شرکت",
    assignable: true,
  },
  {
    code: PERMISSIONS.POSITION_ASSIGNMENTS_READ,
    module: "position_assignments",
    action: "read",
    description: "مشاهده انتساب‌های پست (ادمین)",
    assignable: true,
  },
  {
    code: PERMISSIONS.POSITION_ASSIGNMENTS_WRITE,
    module: "position_assignments",
    action: "write",
    description: "اصلاح، لغو و تنظیم انتساب پست",
    assignable: true,
  },
  {
    code: PERMISSIONS.EMPLOYEE_COMPETENCIES_READ,
    module: "employee_competencies",
    action: "read",
    description: "مشاهده شایستگی ارزیابی‌شده کارکنان",
    assignable: true,
  },
  {
    code: PERMISSIONS.EMPLOYEE_COMPETENCIES_APPROVE,
    module: "employee_competencies",
    action: "approve",
    description: "تأیید یا رد شایستگی ارزیابی‌شده کارکنان",
    assignable: true,
  },
  {
    code: PERMISSIONS.PROFILE_AI_COMPARE_READ,
    module: "profile",
    action: "ai_compare.read",
    description: "مقایسه read-only پروفایل انسانی با تعاریف سازمانی/AI",
    assignable: true,
  },
  {
    code: PERMISSIONS.ORGANIZATION_AUDIT_READ,
    module: "organization",
    action: "audit.read",
    description: "مشاهده تاریخچه audit سازمانی (read-only)",
    assignable: true,
  },
  {
    code: PERMISSIONS.EVALUATION_CYCLES_READ,
    module: "evaluation",
    action: "cycles.read",
    description:
      "مشاهده شرکت‌محور دوره‌های ارزیابی (فقط مدیر شرکت؛ غیرقابل انتساب به نقش سفارشی)",
    assignable: false,
    assignableToCustomRoles: false,
    systemManaged: true,
  },
  {
    code: PERMISSIONS.EVALUATION_CYCLES_WRITE,
    module: "evaluation",
    action: "cycles.write",
    description:
      "ایجاد و مدیریت دوره‌های ارزیابی و زمان‌بندی (فقط مدیر شرکت؛ غیرقابل انتساب به نقش سفارشی)",
    assignable: false,
    assignableToCustomRoles: false,
    systemManaged: true,
  },
  {
    code: PERMISSIONS.EVALUATION_ASSIGNMENTS_READ,
    module: "evaluation",
    action: "assignments.read",
    description:
      "مشاهده همه تخصیص‌های ارزیابی شرکت (فقط مدیر شرکت؛ غیرقابل انتساب به نقش سفارشی)",
    assignable: false,
    assignableToCustomRoles: false,
    systemManaged: true,
  },
  {
    code: PERMISSIONS.EVALUATION_ASSIGNMENTS_WRITE,
    module: "evaluation",
    action: "assignments.write",
    description:
      "مدیریت تخصیص ارزیاب و مشمولین (فقط مدیر شرکت؛ غیرقابل انتساب به نقش سفارشی)",
    assignable: false,
    assignableToCustomRoles: false,
    systemManaged: true,
  },
  {
    code: PERMISSIONS.EVALUATION_TEMPLATES_READ,
    module: "evaluation",
    action: "templates.read",
    description:
      "مشاهده قالب فرم‌های ارزیابی (فقط مدیر شرکت؛ غیرقابل انتساب به نقش سفارشی)",
    assignable: false,
    assignableToCustomRoles: false,
    systemManaged: true,
  },
  {
    code: PERMISSIONS.EVALUATION_TEMPLATES_WRITE,
    module: "evaluation",
    action: "templates.write",
    description:
      "طراحی و انتشار قالب فرم‌های ارزیابی (فقط مدیر شرکت؛ غیرقابل انتساب به نقش سفارشی)",
    assignable: false,
    assignableToCustomRoles: false,
    systemManaged: true,
  },
  {
    code: PERMISSIONS.EVALUATION_PARTICIPATION_READ,
    module: "evaluation",
    action: "participation.read",
    description:
      "دسترسی مشارکت در ارزیابی از طریق تخصیص فردی (ارزیاب/ارزیابی‌شونده) — بدون مجوز نقش سفارشی",
    assignable: false,
    assignableToCustomRoles: false,
    systemManaged: true,
  },
  {
    code: PERMISSIONS.EVALUATION_PARTICIPATION_WRITE,
    module: "evaluation",
    action: "participation.write",
    description:
      "اقدام در جریان ارزیابی بر اساس تخصیص فردی — بدون مجوز نقش سفارشی",
    assignable: false,
    assignableToCustomRoles: false,
    systemManaged: true,
  },
  {
    code: PERMISSIONS.RBAC_ROLES_MANAGE,
    module: "rbac",
    action: "roles.manage",
    description: "مدیریت نقش‌ها و مجوزهای شرکت (فقط مسیر مدیر شرکت)",
    assignable: false,
    assignableToCustomRoles: false,
    systemManaged: true,
  },
  {
    code: PERMISSIONS.ORG_STRUCTURE_VERSION_APPROVE,
    module: "org_structure",
    action: "version.approve",
    description: "تصویب نسخه رسمی ساختار سازمانی",
    assignable: true,
  },
  {
    code: PERMISSIONS.ORG_STRUCTURE_VERSION_PUBLISH,
    module: "org_structure",
    action: "version.publish",
    description: "انتشار نسخه تصویب‌شده و تعیین نسخه جاری",
    assignable: true,
  },
];

export const CATALOG_PERMISSION_CODES = PERMISSION_CATALOG.map((item) => item.code);

export const ASSIGNABLE_PERMISSION_CODES = PERMISSION_CATALOG.filter(
  (item) => item.assignable,
).map((item) => item.code);

export const SYSTEM_ROLE_CODES = {
  SUPER_ADMIN: "SUPER_ADMIN",
  COMPANY_ADMIN: "COMPANY_ADMIN",
  EMPLOYEE: "EMPLOYEE",
};

/** Global system role codes allowed with company_id null (HR_MANAGER is not system). */
export const GLOBAL_SYSTEM_ROLE_CODES = [
  SYSTEM_ROLE_CODES.SUPER_ADMIN,
  SYSTEM_ROLE_CODES.COMPANY_ADMIN,
  SYSTEM_ROLE_CODES.EMPLOYEE,
];

export const isCatalogPermission = (code) =>
  CATALOG_PERMISSION_CODES.includes(code);

export const isAssignablePermission = (code) =>
  ASSIGNABLE_PERMISSION_CODES.includes(code);

/** All evaluation.* codes are system-managed (company admin / participation), not custom-role grants. */
export const EVALUATION_PERMISSION_CODES = PERMISSION_CATALOG.filter(
  (item) => item.module === "evaluation",
).map((item) => item.code);

export const isEvaluationPermission = (code) =>
  EVALUATION_PERMISSION_CODES.includes(code);

export const isAssignableToCustomRoles = (code) => {
  const entry = PERMISSION_CATALOG.find((item) => item.code === code);
  if (!entry) {
    return false;
  }
  if (entry.assignableToCustomRoles === false) {
    return false;
  }
  return entry.assignable !== false;
};