import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createError } from "../src/errors/error.js";
import { tryMapPrismaError } from "../src/errors/prisma-errors.js";

describe("tryMapPrismaError", () => {
  it("returns null for domain errors with statusCode", () => {
    const domain = createError("دسترسی غیرمجاز است", 403, "FORBIDDEN");
    assert.equal(tryMapPrismaError(domain), null);
  });

  it("maps P2002 to conflict response", () => {
    const err = Object.assign(new Error("Unique"), {
      name: "PrismaClientKnownRequestError",
      code: "P2002",
    });
    const mapped = tryMapPrismaError(err);
    assert.equal(mapped.statusCode, 409);
    assert.equal(mapped.code, "UNIQUE_CONSTRAINT_VIOLATION");
    assert.match(mapped.message, /تداخل/);
  });

  it("maps P2025 to not found", () => {
    const err = Object.assign(new Error("Not found"), {
      name: "PrismaClientKnownRequestError",
      code: "P2025",
    });
    const mapped = tryMapPrismaError(err);
    assert.equal(mapped.statusCode, 404);
    assert.equal(mapped.code, "NOT_FOUND");
  });

  it("maps unknown prisma codes to DATABASE_ERROR", () => {
    const err = Object.assign(new Error("Unknown"), {
      name: "PrismaClientKnownRequestError",
      code: "P2099",
    });
    const mapped = tryMapPrismaError(err);
    assert.equal(mapped.statusCode, 500);
    assert.equal(mapped.code, "DATABASE_ERROR");
  });
});