import { createError } from "../../errors/error.js";

export const assertDistinctJobs = (fromJobId, toJobId) => {
  if (fromJobId === toJobId) {
    throw createError(
      "مسیر شغلی نمی‌تواند بین یک شغل و خودش باشد",
      400,
      "JOB_CAREER_PATH_SELF_REFERENCE",
    );
  }
};

/** Directed cycle check (same pattern as goal alignments). */
export const wouldCreateCareerPathCycle = (edges, fromJobId, toJobId) => {
  const adjacency = new Map();

  for (const edge of edges) {
    if (!adjacency.has(edge.fromJobId)) {
      adjacency.set(edge.fromJobId, []);
    }
    adjacency.get(edge.fromJobId).push(edge.toJobId);
  }

  if (!adjacency.has(fromJobId)) {
    adjacency.set(fromJobId, []);
  }
  adjacency.get(fromJobId).push(toJobId);

  const visited = new Set();
  const stack = [toJobId];

  while (stack.length) {
    const current = stack.pop();
    if (current === fromJobId) {
      return true;
    }
    if (visited.has(current)) {
      continue;
    }
    visited.add(current);
    const next = adjacency.get(current) ?? [];
    stack.push(...next);
  }

  return false;
};