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

