export const mapInteractionForViewer = (row, viewerRole) => {
  const base = {
    id: row.id,
    assignmentId: row.assignmentId,
    participantRole: row.participantRole,
    authorEmployeeId: row.authorEmployeeId,
    createdAt: row.createdAt,
    mine: row.participantRole === viewerRole,
  };

  if (row.participantRole === viewerRole) {
    return {
      ...base,
      rawContent: row.rawContent,
      processedContent: row.processedContent,
      publishedContent: row.publishedContent,
    };
  }

  return {
    ...base,
    counterpartMessage: row.publishedContent,
  };
};