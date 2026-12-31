/**
 * Derives home dashboard mode using the same foundation rules as structure design steps.
 */

export const deriveTenantHomeDashboardMode = ({
  departmentCount,
  positionCount,
  activeJobCount,
  activeEmployees,
  incompletePlacements,
}) => {
  const hasUnits = departmentCount > 0;
  const hasPositions = positionCount > 0;
  const hasJobs = activeJobCount > 0;
  const structureFoundationReady = hasUnits && hasPositions && hasJobs;

  const hasActiveEmployees = activeEmployees > 0;
  const placementsReady =
    !hasActiveEmployees || incompletePlacements === 0;

  const essentialSetupComplete = structureFoundationReady && placementsReady;

  return essentialSetupComplete ? "operational" : "onboarding";
};

export const buildOnboardingFocusItems = ({
  departmentCount,
  positionCount,
  activeJobCount,
  incompletePlacements,
  activeEmployees,
  departmentsWithoutManager,
  vacantPositions,
}) => {
  const items = [];

  if (departmentCount === 0) {
    items.push({
      id: "units",
      titleFa: "تعریف واحدهای سازمانی",
      descriptionFa: "حداقل یک واحد فعال برای شروع ساختار لازم است.",
      to: "/structure?step=units",
      priority: 1,
    });
  }
  if (positionCount === 0) {
    items.push({
      id: "positions",
      titleFa: "تعریف پست‌های سازمانی",
      descriptionFa: "پست‌ها محل انتساب کارکنان را مشخص می‌کنند.",
      to: "/structure?step=positions",
      priority: 2,
    });
  }
  if (activeJobCount === 0) {
    items.push({
      id: "jobs",
      titleFa: "تعریف مشاغل",
      descriptionFa: "شغل هر پست برای انتساب کامل کارکنان ضروری است.",
      to: "/workforce?step=jobs",
      priority: 3,
    });
  }
  if (activeEmployees > 0 && incompletePlacements > 0) {
    items.push({
      id: "placements",
      titleFa: "تکمیل انتساب کارکنان",
      descriptionFa: `${incompletePlacements} کارمند فعال انتساب ناقص دارند.`,
      count: incompletePlacements,
      to: "/people",
      priority: 4,
    });
  }
  if (departmentCount > 0 && departmentsWithoutManager > 0) {
    items.push({
      id: "managers",
      titleFa: "تعیین مدیر واحدها",
      descriptionFa: `${departmentsWithoutManager} واحد فاقد پست مدیریتی تعریف‌شده است.`,
      count: departmentsWithoutManager,
      to: "/structure?step=units",
      priority: 5,
    });
  }
  if (vacantPositions > 0) {
    items.push({
      id: "vacant",
      titleFa: "بررسی پست‌های خالی",
      descriptionFa: `${vacantPositions} پست بدون منتسب فعال است.`,
      count: vacantPositions,
      to: "/structure?step=positions",
      priority: 6,
    });
  }

  return items.sort((a, b) => a.priority - b.priority);
};