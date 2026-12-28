import { createError } from "../../errors/error.js";
import { calendarTodayIso, parseDate } from "../../utils/dates.js";
import { toDateOnly } from "../profile-resolution/assignment-resolution.js";
import { runOrgStructurePublishPreflight } from "./org-structure-version-publish-preflight.service.js";

export const RESTORE_CONFLICT_LEVEL = {
  BLOCKING: "BLOCKING",
  WARNING: "WARNING",
  INFORMATION: "INFORMATION",
};

/** مسیر اصلاح بدون ویرایش Snapshot (ساختار عملیاتی) یا با ویرایش آینده */
const REMEDIATION_BY_KIND = {
  POSITION_ASSIGNMENT_NOT_IN_SNAPSHOT:
    "انتساب فعال کارمند را در ماژول پرسنلی به پستی منتقل کنید که در Snapshot نسخهٔ مبنا وجود دارد؛ یا ابتدا ساختار جاری را اصلاح کرده و نسخهٔ جدید از «ساختار جاری» بگیرید.",
  POSITION_NOT_IN_SNAPSHOT:
    "انتساب فعال کارمند را در ماژول پرسنلی به پستی منتقل کنید که در Snapshot نسخهٔ مبنا وجود دارد؛ یا ابتدا ساختار جاری را اصلاح کرده و نسخهٔ جدید از «ساختار جاری» بگیرید.",
  POSITION_ASSIGNMENT_ON_INACTIVE_SNAPSHOT:
    "پیش از بازیابی: انتساب کارمند را خاتمه دهید یا پست را در ساختار عملیاتی فعال کنید و از وضعیت جاری نسخه بگیرید. (ویرایش مستقیم Snapshot در آینده از طریق پیش‌نویس نسخه.)",
  POSITION_INACTIVE_IN_SNAPSHOT:
    "پیش از بازیابی: انتساب کارمند را خاتمه دهید یا پست را در ساختار عملیاتی فعال کنید و از وضعیت جاری نسخه بگیرید.",
  POSITION_NOT_ACTIVE_IN_SNAPSHOT:
    "انتساب PRIMARY فعال را با ظرفیت و وضعیت پست در Snapshot هم‌تراز کنید (پرسنلی یا اصلاح ساختار جاری).",
  JOB_ASSIGNMENT_NOT_IN_SNAPSHOT:
    "انتساب شغلی فعال را به شغلی منتقل کنید که در Snapshot مبنا هست؛ یا ساختار جاری را اصلاح و نسخه از وضعیت جاری ثبت کنید.",
  JOB_NOT_IN_SNAPSHOT:
    "انتساب شغلی فعال را به شغلی منتقل کنید که در Snapshot مبنا هست.",
  JOB_ASSIGNMENT_ON_INACTIVE_SNAPSHOT:
    "انتساب شغلی را خاتمه دهید یا شغل را در ساختار عملیاتی فعال کنید؛ سپس نسخه از ساختار جاری بگیرید.",
  JOB_INACTIVE_IN_SNAPSHOT:
    "انتساب شغلی را خاتمه دهید یا شغل را در ساختار عملیاتی فعال کنید.",
  JOB_NOT_ACTIVE_IN_SNAPSHOT:
    "انتساب شغلی PRIMARY را با وضعیت شغل در Snapshot هماهنگ کنید.",
  POSITION_CAPACITY_EXCEEDED:
    "تعداد انتساب‌های PRIMARY را کاهش دهید یا ظرفیت پست را در ساختار عملیاتی افزایش دهید و نسخه از جاری بگیرید؛ پس از اضافه‌شدن ویرایش Snapshot، ظرفیت در پیش‌نویس نسخه نیز قابل اصلاح خواهد بود.",
  DEPARTMENT_HIERARCHY_CYCLE:
    "چرخه در Snapshot نسخهٔ مبنا غیرقابل بازیابی بدون ویرایش محتوای Snapshot — نسخهٔ دیگری انتخاب کنید یا پس از راه‌اندازی ویرایشگر پیش‌نویس، ساختار را اصلاح کنید.",
  POSITION_MANAGERIAL_CYCLE:
    "روابط مدیریتی Snapshot معیوب است؛ نسخهٔ مبنا دیگر یا اصلاح روابط در پیش‌نویس (قابلیت آینده).",
  POSITION_MANAGERIAL_PRIMARY_CONFLICT:
    "برای هر پست فرزند فقط یک بالادست مدیریتی primary در Snapshot بماند — نیاز به اصلاح Snapshot یا انتخاب نسخهٔ سالم.",
  SNAPSHOT_BROKEN_DEPARTMENT_PARENT:
    "ارجاع شکسته در Snapshot — بدون ویرایش Snapshot قابل حل نیست؛ نسخهٔ دیگر انتخاب شود.",
  SNAPSHOT_BROKEN_ORG_LEVEL_REF:
    "ارجاع رده سازمانی شکسته در Snapshot — نسخهٔ دیگر یا ویرایش آیندهٔ پیش‌نویس.",
  SNAPSHOT_BROKEN_MANAGER_POSITION:
    "پست مدیر واحد در Snapshot موجود نیست — نسخهٔ دیگر یا اصلاح در پیش‌نویس آینده.",
  SNAPSHOT_BROKEN_POSITION_DEPARTMENT:
    "پست به واحد ناموجود اشاره می‌کند — Snapshot معیوب برای بازیابی.",
  SNAPSHOT_BROKEN_RELATION_PARENT:
    "رابطه پست به والد ناموجود — Snapshot معیوب برای بازیابی.",
  SNAPSHOT_BROKEN_RELATION_CHILD:
    "رابطه پست به فرزند ناموجود — Snapshot معیوب برای بازیابی.",
  SNAPSHOT_ENTITY_WRONG_COMPANY:
    "داده Snapshot ناسازگار با شرکت — با پشتیبانی تماس بگیرید.",
  POSITION_DEPARTMENT_WILL_CHANGE:
    "پس از انتشار و عملیاتی‌سازی، واحد پست در ساختار عملیاتی تغییر می‌کند؛ انتساب کارمند دست‌نخورده می‌ماند — سازمان را از نظر گزارش‌دهی بررسی کنید.",
  MANAGER_POSITION_INACTIVE_IN_SNAPSHOT:
    "پست مدیر واحد در Snapshot غیرفعال است — در ساختار جاری مدیر فعال تعریف کنید یا پس از ویرایشگر پیش‌نویس، Snapshot را اصلاح کنید.",
  POSITION_JOB_LINK_NOT_IN_SNAPSHOT:
    "پیوند مشتق پست–شغل با Snapshot مطابقت ندارد؛ معمولاً با هم‌تراز کردن انتساب‌ها یا لینک‌های عملیاتی برطرف می‌شود.",
  LIVE_POSITION_WILL_DEACTIVATE:
    "پس از انتشار این نسخه، پست‌های فعال بدون انتساب که در Snapshot نیستند غیرفعال می‌شوند — اطلاع‌رسانی برای برنامه‌ریزی.",
};

const ASSIGNMENT_KINDS = new Set([
  "POSITION_ASSIGNMENT_NOT_IN_SNAPSHOT",
  "POSITION_NOT_IN_SNAPSHOT",
  "POSITION_ASSIGNMENT_ON_INACTIVE_SNAPSHOT",
  "POSITION_INACTIVE_IN_SNAPSHOT",
  "POSITION_NOT_ACTIVE_IN_SNAPSHOT",
  "JOB_ASSIGNMENT_NOT_IN_SNAPSHOT",
  "JOB_NOT_IN_SNAPSHOT",
  "JOB_ASSIGNMENT_ON_INACTIVE_SNAPSHOT",
  "JOB_INACTIVE_IN_SNAPSHOT",
  "JOB_NOT_ACTIVE_IN_SNAPSHOT",
  "POSITION_CAPACITY_EXCEEDED",
]);

const STRUCTURAL_BLOCKING_KINDS = new Set([
  "DEPARTMENT_HIERARCHY_CYCLE",
  "POSITION_MANAGERIAL_CYCLE",
  "POSITION_MANAGERIAL_PRIMARY_CONFLICT",
  "SNAPSHOT_BROKEN_DEPARTMENT_PARENT",
  "SNAPSHOT_BROKEN_ORG_LEVEL_REF",
  "SNAPSHOT_BROKEN_MANAGER_POSITION",
  "SNAPSHOT_BROKEN_POSITION_DEPARTMENT",
  "SNAPSHOT_BROKEN_RELATION_PARENT",
  "SNAPSHOT_BROKEN_RELATION_CHILD",
  "SNAPSHOT_ENTITY_WRONG_COMPANY",
]);

export const SNAPSHOT_EDIT_ARCHITECTURE_NOTE =
  "ویرایش Snapshot در نسخه‌های PROPOSED (پیش‌نویس): محتوای Snapshot جدا از جداول عملیاتی در جداول org_structure_version_* نگهداری می‌شود؛ API پیشنهادی شامل PATCH روی شاخه‌های departments/positions/relations با اعتبارسنجی همان preflight، قفل پس از تصویب، و عدم تغییر entityIdهای عملیاتی بدون نقشهٔ مهاجرت. تا آن زمان، تعارض‌های انتساب فقط از مسیر پرسنلی/ساختار جاری قابل رفع است.";

const stripUuidFromMessage = (message) =>
  typeof message === "string"
    ? message.replace(/\([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\)/gi, "")
    : message;

export const mapPreflightItemToRestoreConflict = (item, level) => {
  const kind = item.kind ?? "UNKNOWN";
  return {
    kind,
    level,
    message: stripUuidFromMessage(item.message),
    employeeName: item.employeeName ?? null,
    positionTitle: item.positionTitle ?? null,
    jobTitle: item.jobTitle ?? null,
    departmentName: item.departmentName ?? null,
    remediation:
      REMEDIATION_BY_KIND[kind] ??
      (level === RESTORE_CONFLICT_LEVEL.BLOCKING
        ? "تعارض را در ساختار عملیاتی یا انتساب‌ها برطرف کنید، یا نسخهٔ مبنا دیگری انتخاب کنید."
        : null),
    category: ASSIGNMENT_KINDS.has(kind)
      ? "ASSIGNMENT"
      : STRUCTURAL_BLOCKING_KINDS.has(kind)
        ? "STRUCTURAL"
        : "OTHER",
  };
};

/**
 * همان منطق preflight انتشار/عملیاتی‌سازی روی Snapshot مبنا؛ بدون تغییر جداول عملیاتی.
 */
export const runOrgStructureRestorePreflight = async (
  prisma,
  { companyId, content },
) => {
  const effectiveFrom = parseDate(calendarTodayIso());
  const preflight = await runOrgStructurePublishPreflight(prisma, {
    companyId,
    versionId: null,
    effectiveFrom,
    content,
  });

  const blocking = preflight.critical.map((item) =>
    mapPreflightItemToRestoreConflict(item, RESTORE_CONFLICT_LEVEL.BLOCKING),
  );
  const warnings = preflight.warnings.map((item) =>
    mapPreflightItemToRestoreConflict(item, RESTORE_CONFLICT_LEVEL.WARNING),
  );
  const warningsFiltered = [];
  const information = [
    {
      kind: "RESTORE_WORKFLOW_NOTE",
      level: RESTORE_CONFLICT_LEVEL.INFORMATION,
      category: "WORKFLOW",
      message:
        "ایجاد نسخه پیشنهادی فقط Snapshot را کپی می‌کند. تصویب، انتشار و عملیاتی‌سازی هر کدام پیش‌پرواز و مجوز جداگانه دارند.",
      remediation: null,
    },
    {
      kind: "SNAPSHOT_EDIT_FUTURE",
      level: RESTORE_CONFLICT_LEVEL.INFORMATION,
      category: "ARCHITECTURE",
      message: SNAPSHOT_EDIT_ARCHITECTURE_NOTE,
      remediation: null,
    },
  ];

  for (const item of warnings) {
    if (item.kind === "LIVE_POSITION_WILL_DEACTIVATE") {
      information.push({
        ...item,
        level: RESTORE_CONFLICT_LEVEL.INFORMATION,
      });
    } else {
      warningsFiltered.push(item);
    }
  }

  return {
    effectiveAsOf: toDateOnly(effectiveFrom),
    snapshotSummary: preflight.snapshotSummary,
    conflicts: [...blocking, ...warningsFiltered, ...information],
    blocking,
    warnings: warningsFiltered,
    information,
    assignmentConflicts: [...blocking, ...warningsFiltered].filter(
      (c) => c.category === "ASSIGNMENT",
    ),
    structuralBlocking: blocking.filter((c) => c.category === "STRUCTURAL"),
    hasBlockingConflicts: blocking.length > 0,
    hasWarnings: warningsFiltered.length > 0,
    canCreateProposedVersion: blocking.length === 0,
    applyPlan: preflight.applyPlan,
  };
};

export const assertRestoreFromBaseAllowed = (restorePreflight) => {
  if (restorePreflight.canCreateProposedVersion) {
    return;
  }
  throw createError(
    "به‌دلیل تعارض‌های غیرقابل‌حل، امکان ایجاد نسخه پیشنهادی از این Snapshot نیست. پیش‌نمایش بازیابی را ببینید.",
    409,
    "ORG_STRUCTURE_RESTORE_BLOCKED",
    {
      blocking: restorePreflight.blocking,
      assignmentConflicts: restorePreflight.assignmentConflicts,
      structuralBlocking: restorePreflight.structuralBlocking,
    },
  );
};