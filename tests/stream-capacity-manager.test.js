import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  createStreamCapacityManager,
  readStreamConfiguration,
} from "../src/modules/ai-studio/stream-capacity-manager.js";

describe("AI stream capacity manager", () => {
  it("reserves global, per-user, per-company, and per-conversation capacity synchronously", () => {
    const manager = createStreamCapacityManager({
      maxGlobalStreams: 4,
      maxUserStreams: 2,
      maxCompanyStreams: 2,
    });
    const first = manager.acquire({
      requestId: "request-1",
      userId: "user-1",
      companyId: "company-1",
      conversationId: "conversation-1",
    });
    const second = manager.acquire({
      requestId: "request-2",
      userId: "user-1",
      companyId: "company-2",
      conversationId: "conversation-2",
    });

    assert.equal(first.acquired, true);
    assert.equal(second.acquired, true);
    assert.deepEqual(
      manager.acquire({
        requestId: "request-3",
        userId: "user-1",
        companyId: "company-3",
        conversationId: "conversation-3",
      }),
      { acquired: false, reason: "user" },
    );
    assert.deepEqual(
      manager.acquire({
        requestId: "request-4",
        userId: "user-2",
        companyId: "company-2",
        conversationId: "conversation-1",
      }),
      { acquired: false, reason: "conversation" },
    );

    const third = manager.acquire({
      requestId: "request-5",
      userId: "user-2",
      companyId: "company-1",
      conversationId: "conversation-5",
    });
    assert.equal(third.acquired, true);
    assert.deepEqual(
      manager.acquire({
        requestId: "request-6",
        userId: "user-3",
        companyId: "company-1",
        conversationId: "conversation-6",
      }),
      { acquired: false, reason: "company" },
    );
    const fourth = manager.acquire({
      requestId: "request-7",
      userId: "user-3",
      companyId: "company-3",
      conversationId: "conversation-7",
    });
    assert.equal(fourth.acquired, true);
    assert.deepEqual(
      manager.acquire({
        requestId: "request-8",
        userId: "user-4",
        companyId: "company-4",
        conversationId: "conversation-8",
      }),
      { acquired: false, reason: "global" },
    );
    assert.deepEqual(manager.getSnapshot(), {
      activeGlobal: 4,
      activeByUser: { "user-1": 2, "user-2": 1, "user-3": 1 },
      activeByCompany: {
        "company-1": 2,
        "company-2": 1,
        "company-3": 1,
      },
      activeConversations: 4,
    });

    first.releaseOnce();
    assert.equal(first.releaseOnce(), false);
    assert.equal(manager.getSnapshot().activeGlobal, 3);
    const fifth = manager.acquire({
      requestId: "request-9",
      userId: "user-3",
      companyId: "company-1",
      conversationId: "conversation-1",
    });
    assert.equal(fifth.acquired, true);
    fifth.releaseOnce();
    second.releaseOnce();
    third.releaseOnce();
    fourth.releaseOnce();
    assert.deepEqual(manager.getSnapshot(), {
      activeGlobal: 0,
      activeByUser: {},
      activeByCompany: {},
      activeConversations: 0,
    });
  });

  it("isolates independent users and releases reservations without negative counts", () => {
    const manager = createStreamCapacityManager({
      maxGlobalStreams: 2,
      maxUserStreams: 1,
      maxCompanyStreams: 1,
    });
    const first = manager.acquire({
      requestId: "request-1",
      userId: "user-1",
      companyId: "company-1",
      conversationId: "conversation-1",
    });
    const second = manager.acquire({
      requestId: "request-2",
      userId: "user-2",
      companyId: "company-2",
      conversationId: "conversation-2",
    });

    assert.equal(first.acquired, true);
    assert.equal(second.acquired, true);
    assert.equal(first.releaseOnce(), true);
    assert.equal(first.releaseOnce(), false);
    assert.equal(second.releaseOnce(), true);
    assert.equal(second.releaseOnce(), false);
    assert.deepEqual(manager.getSnapshot(), {
      activeGlobal: 0,
      activeByUser: {},
      activeByCompany: {},
      activeConversations: 0,
    });
  });

  it("allows independent companies while atomically enforcing the global limit", () => {
    const manager = createStreamCapacityManager({
      maxGlobalStreams: 50,
      maxUserStreams: 2,
      maxCompanyStreams: 15,
    });
    const reservations = Array.from({ length: 100 }, (_, index) =>
      manager.acquire({
        requestId: `request-${index}`,
        userId: `user-${index}`,
        companyId: `company-${index}`,
        conversationId: `conversation-${index}`,
      }),
    );
    const accepted = reservations.filter((reservation) => reservation.acquired);
    const rejected = reservations.filter((reservation) => !reservation.acquired);

    assert.equal(accepted.length, 50);
    assert.equal(rejected.length, 50);
    assert.ok(rejected.every((reservation) => reservation.reason === "global"));
    assert.equal(manager.getSnapshot().activeGlobal, 50);

    accepted.forEach((reservation) => reservation.releaseOnce());
    assert.deepEqual(manager.getSnapshot(), {
      activeGlobal: 0,
      activeByUser: {},
      activeByCompany: {},
      activeConversations: 0,
    });
  });

  it("uses documented defaults and rejects invalid environment values", () => {
    assert.deepEqual(
      readStreamConfiguration({}),
      {
        maxGlobalStreams: 50,
        maxUserStreams: 2,
        maxCompanyStreams: 15,
        backpressureTimeoutMs: 30_000,
      },
    );
    assert.throws(
      () => readStreamConfiguration({ AI_STREAM_MAX_GLOBAL: "0" }),
      /AI_STREAM_MAX_GLOBAL must be a positive safe integer/,
    );
    assert.throws(
      () => createStreamCapacityManager({
        maxGlobalStreams: 1.5,
        maxUserStreams: 1,
        maxCompanyStreams: 1,
      }),
      /maxGlobalStreams must be a positive safe integer/,
    );
    assert.throws(
      () => readStreamConfiguration({ AI_STREAM_MAX_PER_COMPANY: "0" }),
      /AI_STREAM_MAX_PER_COMPANY must be a positive safe integer/,
    );
  });
});
