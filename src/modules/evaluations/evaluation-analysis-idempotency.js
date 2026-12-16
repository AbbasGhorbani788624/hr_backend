import { createHash } from "node:crypto";

export const hashAnalysisInput = (payload) =>
  createHash("sha256").update(JSON.stringify(payload)).digest("hex");

export const buildAnalysisIdempotencyKey = ({ assignmentId, kind, inputHash, promptVersion }) =>
  `analysis:${assignmentId}:${kind}:${promptVersion}:${inputHash}`;