import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { assertSafeUploadKey } from "../src/utils/fileIntegrity.js";

describe("assertSafeUploadKey", () => {
  it("resolves normal resume keys", () => {
    const resolved = assertSafeUploadKey(
      "acme-co-uuid/resumes/ali-rezaei-1025/resume.pdf",
    );
    assert.match(resolved, /uploads[\\/]acme-co-uuid[\\/]resumes/);
  });

  it("rejects path traversal", () => {
    assert.throws(() => assertSafeUploadKey("../etc/passwd"));
    assert.throws(() => assertSafeUploadKey("users/x/resume/../../secret"));
  });
});