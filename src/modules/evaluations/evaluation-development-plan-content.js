const asStringArray = (value) => {
  if (!Array.isArray(value)) {
    return [];
  }
  return value
    .map((item) => (typeof item === "string" ? item.trim() : ""))
    .filter(Boolean);
};

export const normalizeDevelopmentPlanContent = (raw) => {
  if (raw == null) {
    return null;
  }
  let record = raw;
  if (typeof record === "string") {
    try {
      record = JSON.parse(record);
    } catch {
      return null;
    }
  }
  if (typeof record !== "object" || Array.isArray(record)) {
    return null;
  }

  if (
    record.structuredOutput &&
    typeof record.structuredOutput === "object" &&
    !Array.isArray(record.structuredOutput)
  ) {
    return normalizeDevelopmentPlanContent(record.structuredOutput);
  }

  const title = String(record.title ?? record.planTitle ?? "").trim();

  const summaryParts = [
    record.summary,
    record.executiveSummary,
    record.closingNarrative,
  ]
    .map((part) => (typeof part === "string" ? part.trim() : ""))
    .filter(Boolean);
  const summary = summaryParts.join("\n\n");

  const mapFocusArea = (area) => {
    if (!area || typeof area !== "object") {
      return null;
    }
    const areaTitle = String(area.title ?? area.objective ?? "").trim();
    const rationale = String(
      area.rationale ?? area.description ?? area.why ?? area.outcome ?? "",
    ).trim();
    const suggestedActivities = [
      ...asStringArray(area.suggestedActivities),
      ...asStringArray(area.steps),
      ...asStringArray(area.deliverables),
    ];
    if (!areaTitle && !rationale) {
      return null;
    }
    return {
      title: areaTitle || "حوزه توسعه",
      rationale,
      suggestedActivities,
    };
  };

  let focusAreas = Array.isArray(record.focusAreas)
    ? record.focusAreas.map(mapFocusArea).filter(Boolean)
    : [];

  if (focusAreas.length === 0 && Array.isArray(record.priorityActions)) {
    focusAreas = record.priorityActions.map(mapFocusArea).filter(Boolean);
  }
  if (focusAreas.length === 0 && Array.isArray(record.developmentObjectives)) {
    focusAreas = record.developmentObjectives.map(mapFocusArea).filter(Boolean);
  }

  const overallRecommendations = [
    ...asStringArray(record.overallRecommendations),
    ...asStringArray(record.successMeasures),
    ...asStringArray(record.recommendedCadence),
  ];

  if (!title && !summary && focusAreas.length === 0 && overallRecommendations.length === 0) {
    return null;
  }

  return {
    title: title || "برنامه توسعه فردی",
    summary,
    focusAreas,
    overallRecommendations,
  };
};

export const isDevelopmentPlanContentRenderable = (raw) =>
  normalizeDevelopmentPlanContent(raw) != null;