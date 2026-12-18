const DEBUG_ENV_KEYS = new Set(["1", "true", "yes", "on"]);

export const isEvaluationAssignmentAiDebugEnabled = (env = process.env) =>
  DEBUG_ENV_KEYS.has(
    String(env.EVALUATION_ASSIGNMENT_AI_DEBUG ?? "").trim().toLowerCase(),
  );

export function logEvaluationAssignmentAi(phase, payload, env = process.env) {
  if (!isEvaluationAssignmentAiDebugEnabled(env)) return;
  const line = `[evaluation-assignment-ai] ${phase}`;
  try {
    console.log(line, JSON.stringify(payload, null, 2));
  } catch {
    console.log(line, payload);
  }
}