# AI Response Contract v1.1

This document describes the wire contract shared by the AI Studio backend and
the Generative UI frontend. The backend normalizer and frontend Zod schemas are
independent implementations. They are checked against the same fixtures in
`contracts/ai-response/v1/contract-cases.json`; the fixture file is test input,
not a runtime schema.

## Message envelope

A successful or partially successful message has this shape:

```json
{
  "schemaVersion": "1.1",
  "messageId": "msg-123",
  "requestId": "req-456",
  "status": "complete",
  "blocks": [
    {
      "id": "block-1",
      "type": "text",
      "status": "complete",
      "content": "## Summary\nThe report is ready.",
      "metadata": {}
    }
  ],
  "metadata": {
    "createdAt": "2026-12-08T10:00:00.000Z",
    "completedAt": "2026-12-08T10:00:01.000Z"
  }
}
```

`messageId`, `requestId`, and each `block.id` are non-empty strings up to 128
characters. Block IDs must be unique within the complete message tree. Unknown
top-level or block-envelope properties are invalid. `metadata.createdAt` is
required and non-empty; `completedAt`, provider-independent usage data, and
normalizer warnings may be included as JSON-safe metadata.

Message and block statuses are separate enums. Both currently allow
`pending`, `streaming`, `complete`, `error`, and `cancelled`. An `error` status
requires an `error` object; the presence of a block error does not require the
message itself to be in error. A message may therefore retain successful
siblings alongside errored blocks.

An error object is:

```json
{
  "code": "INVALID_BLOCK_CONTENT",
  "message": "The block content is invalid.",
  "retryable": false,
  "details": { "path": ["rows", 0] }
}
```

`code` and `message` are non-empty strings up to 100 and 500 characters.
`retryable` is required. `details` is an optional JSON object. Error messages
must not include credentials, provider secrets, system prompts, or stack
traces.

An API-level failure that has no message uses a separate envelope:

```json
{
  "schemaVersion": "1.1",
  "requestId": "req-456",
  "status": "error",
  "error": {
    "code": "UPSTREAM_UNAVAILABLE",
    "message": "The AI service is temporarily unavailable.",
    "retryable": true
  }
}
```

## Common block envelope

```json
{
  "id": "block-1",
  "type": "text",
  "status": "complete",
  "content": "Hello",
  "metadata": {}
}
```

`id`, `type`, `status`, `content`, and `metadata` are required. `error` is
optional and required when `status` is `error`; omit it rather than sending
`null` on a successful block. `metadata` and `content` must be JSON-safe.
Completed known blocks use the strict content shapes below. The backend first
normalizes provider output: it drops unknown or invalid optional fields when
the remaining content is valid, and records the repair code and path in
metadata. Dropped extra fields are retained in bounded, sanitized diagnostics
so the frontend can display them separately from the known renderer.
Irreparable content is emitted as an isolated error block with a bounded
sanitized raw preview.

Non-streaming responses may include `metadata.extensions.rawOutput`: a
sanitized preview of the decoded Provider response body before normalization,
capped at 8,000 serialized characters. It is not persisted by the backend and
is not passed to a renderer. Streaming payloads are unchanged.

The content shapes below exclude the common envelope. In each shape, `required`
means required in v1.1 and every other listed field is optional. Unknown block
types are retained as JSON-safe content so a consumer can show a safe fallback;
they are not executed or interpreted as UI.

## Block content schemas

| Type | Required content fields | Optional content fields | Constraints |
|---|---|---|---|
| `text` | string content | — | Markdown-compatible plain text; max 50,000 characters; raw HTML is not executed. |
| `table` | `columns`, `rows` | `title` | 1–50 columns; 0–500 rows. Column: `key` (1–100), `label` (1–200), `align` (`left`/`center`/`right`). Column keys are unique. Row values are JSON. |
| `chart` | `chartType`, `data` | `title`, `description`, `xKey`, `yKey`, `nameKey`, `valueKey`, `series` | `chartType`: `bar`/`line`/`area`/`pie`; up to 500 points and 20 series. Chosen value series must be finite numbers. Series: `key` (1–100), optional `name` (max 200), optional validated CSS `color` (max 50); keys are unique. |
| `image` | `url`, `alt` | `caption` | URL must be safe HTTP(S), max 2,048 characters; `alt` 1–500; `caption` max 1,000. |
| `video` | `url` | `title`, `poster` | URL and poster must be safe HTTP(S), max 2,048; title max 500. |
| `code` | `code`, `language` | `filename` | Code max 50,000; language 1–50; filename max 255. Code is display-only, never executed. |
| `math` | `expression` | `displayMode` | Expression 1–5,000; `displayMode` is boolean. |
| `json` | `data` | `title` | `data` is a JSON value within the global JSON limits; title max 500. |
| `form` | `title`, `fields` | `description`, `submitLabel`, legacy `action` | Title 1–500; description max 2,000; submit label max 100; 1–30 fields with unique names. Legacy `action` (1–100) is accepted but ignored. See Form below. Form submissions are sent only as a subsequent chat message. |
| `action_button` | `action`, `label` | `input` | Legacy display-only block; action is inert metadata (1–100), label 1–200, input is JSON. The host never executes it. |
| `pdf` | `url` | `title` | Safe HTTP(S) URL, max 2,048; title max 500. |
| `map` | `center`, `markers` | `zoom` | Center has `lat` (-90..90) and `lng` (-180..180). Up to 50 markers; each has `lat`, `lng`, and `label` (1–200), optional `description` (max 1,000). Zoom is integer 1–18. |
| `tool_result` | `toolName`, `status` | `summary`, `data` | Tool name 1–200; status is `success`/`error`/`pending`; summary max 2,000; data is JSON. Rendering a result never executes a tool. |
| `custom` | `component`, `props` | — | Component name 1–100, matching `[A-Za-z][A-Za-z0-9_]*`; props is a JSON object validated against that component's registered schema. |
| `layout` | `direction`, `children` | `align`, `gap`, `title` | Direction `row`/`column`; align `start`/`center`/`stretch`; gap `sm`/`md`/`lg`; title max 200. |
| `grid` | `columns`, `children` | `gap`, `title` | Columns 1–4; gap `sm`/`md`/`lg`; title max 200. |
| `card` | `children` | `title`, `description`, `variant` | Title max 200; description max 1,000; variant `default`/`muted`/`outline`. |

`layout`, `grid`, and `card` children are ordered block envelopes, not arbitrary
HTML. Each container has at most 12 direct children. Composition is limited to
4 levels and 100 total nodes (including roots), and the top-level list is
limited to 100 blocks. The same limits apply when the frontend adapts a
malformed or over-budget payload.

### Form fields

Every field has `fieldType`, `name` (1–100), `label` (1–200), and optional
boolean `required`, type-checked `defaultValue`, and
`visibleWhen: { "field": "<name>", "equals": <scalar> }`. Conditions compare one
unconditional source field by exact value; condition sources must be visible
without a condition, preventing dependency cycles. A condition's `equals` type
must match the source (string for text/email/textarea/select, number for
number, boolean for checkbox). Values entered in hidden fields are omitted from
submission. Supported types and additional properties:

| `fieldType` | Additional fields |
|---|---|
| `text` | optional `placeholder` (max 500), `minLength` and `maxLength` (integers 0–5,000; minimum must not exceed maximum), string `defaultValue` (max 5,000) |
| `email` | optional `placeholder` (max 500), valid email `defaultValue` (max 320) |
| `number` | optional finite `min`, `max`, `step`; min must not exceed max and step must be positive; numeric `defaultValue` must be in range and match step |
| `textarea` | optional `placeholder` (max 500), `rows` (integer 2–20), string `defaultValue` (max 10,000) |
| `select` | required `options`, 1–50 unique `{ "value": "...", "label": "..." }` entries; both strings 1–200; `defaultValue` must match an option |
| `checkbox` | boolean `defaultValue`; a required checkbox can only default to `true` |

The renderer validates values against these constraints. In the AI Chat page,
submitting a form adds a user message containing the visible field labels,
names, and values, then sends it through the existing authenticated Chat API
for the AI to answer. Form submissions are not written to a backend storage
table or database. They exist only in the current in-memory conversation and
the Chat API request to the configured AI Provider. Forms do not invoke host
actions or external operations.

Inputs to Chat are strictly limited to `text`, `email`, `number`, `textarea`,
`select`, and `checkbox`; `file` and file-upload controls are not supported.

### Custom UI registry

The backend's built-in allowlist is `StatCard`, `ProgressCard`, and `InfoCard`,
with their props constrained as follows:

* `StatCard`: required `label` (string, max 500) and `value` (finite number or
  string); optional string `hint` and `trend`.
* `ProgressCard`: required string `title` and finite number `value`; optional
  finite `max` and string `description`.
* `InfoCard`: required string `title` and `body`; optional `variant` of
  `default` or `warning`.

The `submit_content_blocks` schema requires every `custom` block to include a
string `component` and object-valued `props`. For compatibility with legacy
inputs that reach normalization, flat fields declared by a registered
component may be moved into `props`; this is recorded as a
`CUSTOM_FLAT_PROPS` normalization change. Unknown fields are not promoted to
component props, and invalid component props remain validation errors.

The frontend host may register additional components and Zod props schemas,
but the backend does not currently receive that registry. Such components
must not be emitted by the backend until an equivalent server-side allowlist
and props validator is configured. Arbitrary HTML, JavaScript, JSX, or code
execution is never part of `custom`.

## JSON, URL, and raw-content rules

JSON values use finite numbers, booleans, null, strings up to 10,000 characters,
arrays of at most 500 entries, and objects of at most 500 properties. Nesting
depth is at most 20. Object keys are at most 200 characters; `__proto__`,
`constructor`, and `prototype` are forbidden. Non-JSON values are rejected.
Block-specific text length limits still apply.

URLs must be HTTP(S), have no embedded username/password, and must not target
localhost, local/private IP ranges, or local hostnames. URL validation is
structural and does not replace network-level SSRF protection when a server
fetches a URL.

Invalid blocks are isolated: the normalizer sets `status: "error"`, attaches a
validation error, and preserves only a bounded sanitized raw preview (up to
8,000 serialized characters). Secret-looking keys and common token patterns
are redacted; prototype keys are removed. Diagnostics contain validation codes
and paths, not provider prompts, credentials, or stack traces. Non-streaming
`metadata.extensions.rawOutput` is a distinct, bounded, sanitized copy of the
decoded Provider response body before normalization; it does not contain HTTP
headers, is not persisted, and is ignored by renderers. The frontend
renders fallback data as escaped text or structured inert values; it never
interprets it as HTML or executes it. If a response contains blocks, the message can still be
`status: "complete"` even when an individual block has `status: "error"`; this
means processing finished and allows valid siblings and per-block fallbacks to
remain visible.

## Success, partial failure, and invalid examples

Mixed content retains its input order. A valid block is unchanged when another
block is invalid. The invalid block below keeps its sanitized preview so the
frontend can show a useful fallback:

```json
{
  "schemaVersion": "1.1",
  "messageId": "msg-mixed",
  "requestId": "req-mixed",
  "status": "complete",
  "blocks": [
    {
      "id": "text-1",
      "type": "text",
      "status": "complete",
      "content": "Summary",
      "metadata": {}
    },
    {
      "id": "table-1",
      "type": "table",
      "status": "error",
      "content": {
        "columns": [{ "key": "name", "extra": true }]
      },
      "metadata": { "diagnostics": { "code": "INVALID_BLOCK_CONTENT" } },
      "error": {
        "code": "INVALID_BLOCK_CONTENT",
        "message": "The block content is invalid.",
        "retryable": false,
        "details": { "path": ["columns", 0, "extra"] }
      }
    },
    {
      "id": "card-1",
      "type": "card",
      "status": "complete",
      "content": {
        "title": "Details",
        "children": [
          {
            "id": "nested-1",
            "type": "text",
            "status": "complete",
            "content": "Nested content",
            "metadata": {}
          }
        ]
      },
      "metadata": {}
    }
  ],
  "metadata": { "createdAt": "2026-12-08T10:00:00.000Z" }
}
```

This is invalid v1.1 because the required message metadata is missing and a
block marked `error` has no `error` object:

```json
{
  "schemaVersion": "1.1",
  "messageId": "msg-invalid",
  "requestId": "req-invalid",
  "status": "complete",
  "blocks": [
    {
      "id": "block-1",
      "type": "text",
      "status": "error",
      "content": "Bad",
      "metadata": {}
    }
  ],
  "metadata": {}
}
```

## Streaming event envelope

Every SSE event's `data` is a JSON object with the following common fields:

```json
{
  "schemaVersion": "1.1",
  "requestId": "req-456",
  "messageId": "msg-123",
  "sequence": 4,
  "event": "block.delta",
  "payload": {
    "blockId": "block-1",
    "offset": 0,
    "delta": { "text": "Hello" }
  }
}
```

`sequence` starts at 1 and increases by exactly one for every event in the
request. SSE `id` is `<requestId>:<sequence>` and the SSE `event` field must
match the JSON `event`. Consumers ignore an already-seen sequence, reject gaps,
and require the first event to be `message.started`. Events retain the
following payloads:

* `message.started`: `{ status: "streaming", metadata }`
* `block.started`: `{ blockId, type, status: "streaming" }`
* `block.delta`: `{ blockId, offset, delta: { text } }` (text blocks only)
* `block.completed` / `block.invalid`: `{ block: AIResponseBlock }`
* `message.completed`: `{ message: AIResponseMessage }`
* `message.error`: `{ message?, error }`
* `message.cancelled`: `{ status: "cancelled" }`

Structured content is emitted only after normalization and validation; partial
JSON is not a completed block. Disconnect aborts the provider request.
Cancellation is terminal. The current implementation does not support replay
or resume from a prior sequence; event IDs are for ordering/deduplication only.
Provider-native structured-output calls are transport details and never emit
tool lifecycle events. No application tool is registered or executed;
`tool_result` is a display-only block type.

## Backend-to-frontend mapping

| Wire block | Frontend adapter / renderer |
|---|---|
| `text` | Converts string content to the existing Markdown text block. |
| `table`, `chart`, `image`, `video`, `code`, `math`, `json`, `form`, `action_button`, `pdf`, `map`, `tool_result`, `custom` | Removes the wire envelope and validates the type-specific content against the existing frontend block schema and registry. Existing renderers are reused. |
| `layout`, `grid`, `card` | Recursively maps child envelopes, validates each child independently, and passes renderer-native children to the existing composition renderer. |
| Unknown type or invalid block | Replaced by a plain-text fallback for that block; healthy siblings remain. No unknown content is executed. |

The renderer's internal envelope remains `{ "version": 1, "blocks": [...] }`;
it is not the API wire envelope. The adapter is the boundary between the two.
Legacy `{ messageId, blocks }` payloads remain accepted by the frontend adapter
for compatibility, but new backend responses use the versioned envelope.

## Versioning and compatibility

The backend emits `"1.1"` and both backend and frontend accept `"1.0"` and
`"1.1"` during this additive rollout. V1.1 adds optional form field
`defaultValue` and `visibleWhen` properties; v1.0 form payloads remain valid.
Known objects are strict, so adding/removing fields, changing requiredness,
changing enum values, or changing content semantics is not silently
forward-compatible.

The current request contract has no schema-version negotiation field. Deploy
the frontend that accepts v1.1 before enabling a backend that emits v1.1; older
frontend builds reject the new version. Future incompatible evolution requires
a new negotiated/dual-supported schema version. Do not claim transparent
compatibility for a future version.

The backend and frontend schemas intentionally remain separate runtime
implementations. Every change to either must update the shared fixtures and
both conformance test suites in the same change.
