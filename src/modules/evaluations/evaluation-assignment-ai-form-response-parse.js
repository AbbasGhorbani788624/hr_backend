/** Parse chat form-submit copy into { [fieldName]: value }. */
export const parseAssignmentAiFormResponseAnswers = (content) => {
  const answers = {};
  for (const line of String(content ?? "").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("-")) {
      continue;
    }
    const match = trimmed.match(/^-\s+.+\s+\(([^)]+)\):\s+(.+)$/);
    if (!match) {
      continue;
    }
    const name = match[1].trim();
    const raw = match[2].trim();
    if (!name) {
      continue;
    }
    try {
      answers[name] = JSON.parse(raw);
    } catch {
      answers[name] = raw;
    }
  }
  return answers;
};