import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { formatSequentialCode } from "../src/services/company-code-sequence.service.js";

const servicePath = join(
  dirname(fileURLToPath(import.meta.url)),
  "../src/services/company-code-sequence.service.js",
);

test("formatSequentialCode pads per sequence definition (live allocator helper)", () => {
  assert.equal(formatSequentialCode("UNIT", 42, 5), "UNIT-00042");
});

test("live allocateCompanyCode still updates company_code_sequences (source contract)", () => {
  const source = readFileSync(servicePath, "utf8");
  assert.match(source, /company_code_sequences/);
  assert.match(source, /export const allocateCompanyCode/);
});

test("draft allocation service does not reference company_code_sequences", () => {
  const draftAllocPath = join(
    dirname(fileURLToPath(import.meta.url)),
    "../src/modules/org-structure-version/org-structure-version-draft-code-allocation.service.js",
  );
  const source = readFileSync(draftAllocPath, "utf8");
  assert.doesNotMatch(source, /company_code_sequences/);
  assert.doesNotMatch(source, /allocateCompanyCode/);
  assert.doesNotMatch(source, /\bdepartments\b/);
  assert.doesNotMatch(source, /\bpositions\b/);
});