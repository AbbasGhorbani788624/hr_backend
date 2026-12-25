/** @typedef {{ code: string; name: string; rank: number }} DepartmentOrganizationalLevelSpec */

/** @type {DepartmentOrganizationalLevelSpec[]} */
export const DEFAULT_DEPARTMENT_ORGANIZATIONAL_LEVELS = [
  { code: "BOARD", name: "هیئت‌مدیره", rank: 1 },
  { code: "CEO", name: "مدیرعامل", rank: 2 },
  { code: "VP", name: "معاونت", rank: 3 },
  { code: "MANAGEMENT", name: "مدیریت", rank: 4 },
  { code: "SUPERVISION", name: "سرپرستی", rank: 5 },
  { code: "LEAD_SPECIALIST", name: "کارشناس مسئول", rank: 6 },
  { code: "SPECIALIST", name: "کارشناس", rank: 7 },
  { code: "CONSULTANT", name: "مشاور", rank: 8 },
  { code: "EMPLOYEE_LEVEL", name: "کارمند", rank: 9 },
  { code: "WORKER", name: "کارگر", rank: 10 },
];