/**
 * Dedupe competency contributions by competencyId; pick highest required level rank.
 */

const contributionRank = (row) => row.levelRank ?? 0;

export const mergeCompetencyContributions = (contributions) => {
  const sorted = [...contributions].sort((a, b) => {
    const byCompetency = a.competencyId.localeCompare(b.competencyId);
    if (byCompetency !== 0) {
      return byCompetency;
    }
    return a.lineId.localeCompare(b.lineId);
  });

  const byCompetency = new Map();

  for (const row of sorted) {
    const provenanceEntry = {
      competencyId: row.competencyId,
      sourceEntity: row.sourceEntity,
      sourceEntityId: row.sourceEntityId,
      sourceProfileId: row.profileId,
      sourceProfileVersion: row.profileVersion,
      levelId: row.levelId,
      levelRank: contributionRank(row),
      relationshipType: row.relationshipType,
      propagationId: row.propagationId ?? null,
      lineId: row.lineId,
      scope: row.scope,
      ownerId: row.ownerId,
      source: row.source,
    };

    let bucket = byCompetency.get(row.competencyId);
    if (!bucket) {
      bucket = {
        competencyId: row.competencyId,
        competencyName: row.competencyName,
        competencyCode: row.competencyCode,
        finalLevelId: row.levelId,
        finalLevelRank: contributionRank(row),
        contributions: [provenanceEntry],
        hasDirect: row.relationshipType === "DIRECT",
        hasInherited: row.relationshipType === "INHERITED",
      };
      byCompetency.set(row.competencyId, bucket);
      continue;
    }

    bucket.contributions.push(provenanceEntry);
    const rank = contributionRank(row);
    if (rank > bucket.finalLevelRank) {
      bucket.finalLevelRank = rank;
      bucket.finalLevelId = row.levelId;
    }
    if (row.relationshipType === "DIRECT") {
      bucket.hasDirect = true;
    }
    if (row.relationshipType === "INHERITED") {
      bucket.hasInherited = true;
    }
  }

  return [...byCompetency.values()]
    .map((bucket) => {
      let relationshipType = "DIRECT";
      if (bucket.hasDirect && bucket.hasInherited) {
        relationshipType = "MERGED";
      } else if (bucket.hasInherited) {
        relationshipType = "INHERITED";
      }

      const primary = bucket.contributions[0];
      return {
        kind: "COMPETENCY_EXPECTATION",
        data: {
          id: primary.lineId,
          competencyId: bucket.competencyId,
          competencyName: bucket.competencyName,
          competencyCode: bucket.competencyCode,
          levelId: bucket.finalLevelId,
          importance: primary.importance ?? null,
          weight: primary.weight ?? null,
          source: primary.source,
          status: "ACTIVE",
        },
        source: primary.source,
        scope: primary.scope,
        ownerId: primary.ownerId,
        profileId: primary.profileId,
        profileVersion: primary.sourceProfileVersion,
        relationshipType,
        provenance: {
          finalLevelId: bucket.finalLevelId,
          finalLevelRank: bucket.finalLevelRank,
          mergeRule: "MAX_LEVEL",
          contributions: bucket.contributions,
        },
      };
    })
    .sort((a, b) => a.data.competencyId.localeCompare(b.data.competencyId));
};