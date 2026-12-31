import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildCompanyStorageFolderName,
  buildEmployeeStorageFolderName,
  buildResumeStorageRelativeKey,
  slugifyPathSegment,
} from "../src/modules/person-profile/resume-storage-path.service.js";

const companyId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

describe("resume-storage-path.service", () => {
  it("builds company folder with slug and stable id", () => {
    assert.equal(
      buildCompanyStorageFolderName("آریا Company!", companyId),
      `آریا-company-${companyId}`,
    );
    assert.equal(
      buildCompanyStorageFolderName("Acme", companyId),
      `acme-${companyId}`,
    );
  });

  it("builds employee folder with name and code", () => {
    assert.equal(
      buildEmployeeStorageFolderName({
        firstName: "Ali",
        lastName: "Rezaei",
        employeeCode: "1025",
      }),
      "ali-rezaei-1025",
    );
  });

  it("falls back to personnel code when name missing", () => {
    assert.equal(
      buildEmployeeStorageFolderName({
        firstName: "",
        lastName: "",
        employeeCode: "1025",
      }),
      "1025",
    );
  });

  it("separates similar employees across companies via company id in path", () => {
    const otherCompanyId = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
    const keyA = buildResumeStorageRelativeKey({
      companyName: "Acme",
      companyId,
      firstName: "Ali",
      lastName: "Rezaei",
      employeeCode: "1025",
      extension: ".pdf",
    });
    const keyB = buildResumeStorageRelativeKey({
      companyName: "Acme",
      companyId: otherCompanyId,
      firstName: "Ali",
      lastName: "Rezaei",
      employeeCode: "1025",
      extension: ".pdf",
    });
    assert.notEqual(keyA, keyB);
    assert.match(keyA, /^acme-.*\/resumes\/ali-rezaei-1025\/resume\.pdf$/);
  });

  it("slugify trims and collapses separators", () => {
    assert.equal(slugifyPathSegment("  Hello   World  "), "hello-world");
  });
});