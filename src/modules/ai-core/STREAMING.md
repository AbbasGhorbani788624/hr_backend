# AI Chat Streaming Contract

## Endpoint

`POST /api/chat/stream` accepts the same authenticated JSON request body as
`POST /api/chat`. It requires an `Idempotency-Key` header containing 1-128
ASCII letters, digits, dots, underscores, colons, or hyphens. The response is
Server-Sent Events (`text/event-stream`); request validation and authentication
errors are ordinary versioned JSON error responses sent before the stream opens.

The endpoint does not retry Provider requests. A `401` refresh performed by the
browser happens before the authenticated chat handler runs. A manual chat retry
uses a new idempotency key.

## Conversations

The Frontend creates a Backend-owned Conversation for a new chat with the
authenticated endpoint:

```http
POST /api/chat/conversations
```

The response contains an opaque `conversationId`. Send that ID in subsequent
`/api/chat/stream` request bodies to keep requests associated with that
Conversation. The Backend verifies that a supplied UUID exists and belongs to
the authenticated user; missing or foreign UUIDs return
`CONVERSATION_NOT_FOUND`. The client does not choose or assert ownership using
a `companyId`.

Conversation rows currently store ownership and creation time only; chat
messages and history are not persisted by this feature.

During rollout, `conversationId` remains optional. Requests without one share
a legacy Conversation per authenticated user, so older clients and multiple
tabs that do not send an ID cannot be distinguished from each other. A
non-UUID legacy identifier is mapped to a user-scoped canonical ID. These
compatibility paths should be removed after all clients persist and send the
Backend-issued ID.

The canonical ID is also included in
`message.started.payload.metadata.conversationId`; the event name, ordering,
and schema-version 1.1 envelope are unchanged.

## Event envelope

Every event uses the current schema version `1.1` and has a strictly increasing sequence:

```json
{
  "schemaVersion": "1.1",
  "requestId": "fastify-request-id",
  "messageId": "uuid",
  "sequence": 3,
  "event": "block.delta",
  "payload": {
    "blockId": "block-1",
    "offset": 0,
    "delta": { "text": "Validated text" }
  }
}
```

The SSE `event` field repeats the envelope's `event`. Its `id` is
`<requestId>:<sequence>`. Heartbeats are SSE comments (`: heartbeat`) and do
not consume a sequence number.

The Backend accepts compatible `1.0` input during the additive form-field
rollout but emits `1.1`; deploy a frontend that accepts `1.1` before enabling
the updated Backend.

## Events

| Event | Payload |
| --- | --- |
| `message.started` | `{ status: "streaming", metadata: { createdAt } }` |
| `block.started` | `{ blockId, type, status: "streaming" }` |
| `block.delta` | `{ blockId, offset, delta: { text } }`; text blocks only |
| `block.completed` | `{ block: AIResponseBlock }` after validation |
| `block.invalid` | `{ block: AIResponseBlock }` with `status: "error"` |
| `message.completed` | `{ message: AIResponseMessage }` with `status: "complete"` |
| `message.error` | `{ status?: "error", message?: AIResponseMessage, error }` |
| `message.cancelled` | `{ status: "cancelled" }` |

`submit_content_blocks` is only a Provider-native structured-output transport
used to receive validated content. It is not an application tool and never
produces chat lifecycle events. Other Provider function calls are ignored;
the Backend does not authorize or execute them. The `tool_result` block type
is display-only content and does not execute anything.

## Ordering, validation, and completion

The Backend consumes Provider chunks in order and handles SSE frames split
across network chunks. It requires a Provider finish marker before accepting a
response (OpenAI-compatible `finish_reason` followed by `[DONE]`, Anthropic
`message_stop`, or Gemini `finishReason` and stream closure). An early EOF,
malformed Provider frame, timeout, or Provider error becomes `message.error`;
incomplete structured-output JSON is never published as a completed block.

Structured Provider output is buffered until the Provider reports completion,
then normalized and validated block by block. Only validated text is emitted
as `block.delta` (bounded to 512 characters per event); structured blocks are
published only as `block.completed` or `block.invalid`. Because current
Providers are instructed to return structured output, visible text may
not arrive until that output has been fully validated.

The Frontend ignores a repeated sequence number, rejects a sequence gap or
message-ID change, and requires a valid `message.completed` or a terminal
error/cancellation event. It does not automatically reconnect. `Last-Event-ID`
is not a resume feature and is not supported.

## Lifecycle, cancellation, and idempotency

The Backend sends a heartbeat every 15 seconds, disables intermediary response
buffering, and observes response disconnects. Disconnecting or cancelling the
Frontend request aborts the Provider fetch and its active body reader. A
disconnected client cannot receive `message.cancelled`; that event is reserved
for an in-band cancellation while the connection remains writable.

Idempotency keys are tracked in a bounded, process-local ledger for ten minutes
after completion. A repeated key is rejected with HTTP 409 rather than starting
Provider work again. This guard is not shared across Backend replicas and does
not survive process restarts; deployments requiring cross-replica guarantees
must use a shared idempotency store. No Provider retry or stream resume is
attempted.

## Concurrency limits and deployment scope

The Backend resolves Company context from active Backend-side memberships; it
does not trust a client-supplied `X-Company-Id`. Missing or ambiguous Company
context is rejected before stream capacity is reserved. The Backend then
reserves Global, User, Company, and Conversation capacity synchronously in
each Node.js process, after verifying Conversation ownership and before
starting Provider work. Only one stream may hold a given Conversation lock at
a time. Conversation-lock conflicts return HTTP 409
(`CONVERSATION_STREAM_LOCKED`); capacity-limit rejections return HTTP 429
(`STREAM_CAPACITY_LIMIT_REACHED`). Reservations are released once during
completion, failure, or disconnect.

Configure the limits with positive integers:

| Environment variable | Default | Meaning |
| --- | ---: | --- |
| `AI_STREAM_MAX_GLOBAL` | `50` | Active streams in this Node.js process |
| `AI_STREAM_MAX_PER_USER` | `2` | Active streams for one authenticated user |
| `AI_STREAM_MAX_PER_COMPANY` | `15` | Active streams for one resolved Company |
| `AI_STREAM_DRAIN_TIMEOUT_MS` | `30000` | Maximum wait for a writable SSE response |

These in-memory capacity and Conversation locks are shared by route
registrations within one process, but not between workers, replicas, or process
restarts. The limits therefore are not deployment-wide guarantees. The current
deployment target is one Backend process per installation.

The new Conversation records are stored in `ai_studio_conversations` and owned
by the authenticated User. Apply the corresponding Prisma migration as part of
deployment before enabling the updated routes, then deploy the Backend before
the Frontend that calls the Conversation-creation endpoint.

