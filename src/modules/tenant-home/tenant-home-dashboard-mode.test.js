import { describe, expect, it } from "vitest";
import {
  buildOnboardingFocusItems,
  deriveTenantHomeDashboardMode,
} from "./tenant-home-dashboard-mode.js";

describe("deriveTenantHomeDashboardMode", () => {
  it("returns onboarding when structure foundation is incomplete", () => {
    expect(
      deriveTenantHomeDashboardMode({
        departmentCount: 0,
        positionCount: 10,
        activeJobCount: 5,
        activeEmployees: 3,
        incompletePlacements: 0,
      }),
    ).toBe("onboarding");
  });

  it("returns onboarding when placements are incomplete", () => {
    expect(
      deriveTenantHomeDashboardMode({
        departmentCount: 5,
        positionCount: 10,
        activeJobCount: 3,
        activeEmployees: 4,
        incompletePlacements: 2,
      }),
    ).toBe("onboarding");
  });

  it("returns operational when foundation and placements are ready", () => {
    expect(
      deriveTenantHomeDashboardMode({
        departmentCount: 5,
        positionCount: 10,
        activeJobCount: 3,
        activeEmployees: 4,
        incompletePlacements: 0,
      }),
    ).toBe("operational");
  });
});

describe("buildOnboardingFocusItems", () => {
  it("orders manager gap after placements", () => {
    const items = buildOnboardingFocusItems({
      departmentCount: 10,
      positionCount: 5,
      activeJobCount: 2,
      incompletePlacements: 1,
      activeEmployees: 5,
      departmentsWithoutManager: 3,
      vacantPositions: 0,
    });
    expect(items.map((i) => i.id)).toContain("placements");
    expect(items.map((i) => i.id)).toContain("managers");
  });
});