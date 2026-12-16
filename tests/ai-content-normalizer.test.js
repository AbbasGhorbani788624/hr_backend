import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  normalizeAIResponse,
  validateAIResponse,
} from "../src/modules/ai-studio/content-normalizer.js";

const validBlocks = [
  { type: "text", content: "Hello" },
  {
    type: "table",
    columns: [{ key: "month", label: "Month" }],
    rows: [{ month: "May" }],
  },
  {
    type: "chart",
    chartType: "bar",
    data: [{ month: "May", value: 12 }],
    xKey: "month",
    yKey: "value",
  },
  { type: "image", url: "https://cdn.example.com/image.png", alt: "Chart" },
  { type: "video", url: "https://cdn.example.com/video.mp4" },
  { type: "code", code: "console.log(1)", language: "js" },
  { type: "math", expression: "x + 1" },
  { type: "json", data: { ok: true } },
  {
    type: "form",
    title: "Feedback",
    action: "legacy-submit",
    fields: [{ fieldType: "text", name: "comment", label: "Comment" }],
  },
  {
    type: "action_button",
    action: "refresh",
    label: "Refresh",
  },
  { type: "pdf", url: "https://cdn.example.com/report.pdf" },
  {
    type: "map",
    center: { lat: 35.7, lng: 51.4 },
    markers: [{ lat: 35.7, lng: 51.4, label: "Tehran" }],
  },
  {
    type: "tool_result",
    toolName: "lookup",
    status: "success",
    data: { count: 1 },
  },
  {
    type: "custom",
    component: "StatCard",
    props: { label: "Users", value: 12 },
  },
  {
    type: "layout",
    direction: "column",
    children: [{ type: "text", content: "Nested" }],
  },
  {
    type: "grid",
    columns: 2,
    children: [{ type: "text", content: "Nested" }],
  },
  {
    type: "card",
    title: "Summary",
    children: [{ type: "text", content: "Nested" }],
  },
];

const invalidBlocks = [
  { type: "text" },
  { type: "table", columns: "bad", rows: [] },
  { type: "chart", chartType: "radar", data: "bad" },
  { type: "image", url: "javascript:alert(1)", alt: "bad" },
  { type: "video", url: "file:///etc/passwd" },
  { type: "code", code: 123, language: "" },
  { type: "math", expression: "" },
  { type: "json" },
  { type: "form", title: "Form", fields: [] },
  { type: "pdf", url: "http://127.0.0.1/report.pdf" },
  { type: "map", center: { lat: 95, lng: 181 }, markers: [] },
  { type: "tool_result", toolName: "", status: "ok" },
  { type: "custom", component: "ArbitraryCode", props: {} },
  { type: "layout", direction: "diagonal", children: [] },
  { type: "grid", columns: 8, children: [] },
  { type: "card", title: "Missing children" },
];

function normalize(blocks, options = {}) {
  return normalizeAIResponse(
    { structuredOutput: { blocks } },
    {
      messageId: "message-test",
      requestId: "request-test",
      createdAt: "2026-12-07T10:00:00.000Z",
      ...options,
    },
  );
}

describe("AI response content normalizer and validator", () => {
  it("normalizes every supported block to the versioned envelope", () => {
    const response = normalize(validBlocks);

    assert.equal(response.schemaVersion, "1.1");
    assert.equal(response.status, "complete");
    assert.equal(response.blocks.length, validBlocks.length);
    for (const block of response.blocks) {
      assert.equal(block.status, "complete");
      assert.equal(typeof block.id, "string");
      assert.deepEqual(block.metadata, {});
    }
    assert.deepEqual(validateAIResponse(response), []);
  });

  it("isolates invalid, missing, and wrong-typed block fields", () => {
    const response = normalize([
      ...invalidBlocks.slice(0, 4),
      { type: "text", content: "Healthy sibling" },
      ...invalidBlocks.slice(4),
    ]);

    assert.equal(response.status, "complete");
    assert.equal(response.blocks.length, invalidBlocks.length + 1);
    for (const [index, raw] of [...invalidBlocks.slice(0, 4), ...invalidBlocks.slice(4)].entries()) {
      const blockIndex = index < 4 ? index : index + 1;
      const block = response.blocks[blockIndex];
      assert.equal(block.type, raw.type);
      assert.equal(block.status, "error");
      assert.equal(block.error.code, "INVALID_BLOCK_CONTENT");
      assert.ok(Object.hasOwn(block, "content"));
    }
    assert.deepEqual(response.blocks[4].content, "Healthy sibling");
  });

  it("retains bounded redacted raw content and records validation paths", () => {
    const response = normalize([
      {
        type: "image",
        url: "javascript:sk-abcdefghijklmnopqrstuvwxyz123456",
        alt: "unsafe image",
      },
    ]);
    const block = response.blocks[0];

    assert.equal(block.status, "error");
    assert.ok(block.metadata.diagnostics.path.includes("url"));
    const raw = JSON.stringify(block.content);
    assert.ok(!raw.includes("sk-abcdefghijklmnopqrstuvwxyz123456"));
    assert.ok(!raw.includes("private input"));
  });

  it("keeps unknown blocks for graceful frontend fallback", () => {
    const response = normalize([
      { type: "future_meter", value: 42, nested: { ok: true } },
    ]);
    assert.equal(response.blocks[0].type, "future_meter");
    assert.equal(response.blocks[0].status, "complete");
    assert.deepEqual(response.blocks[0].content, {
      value: 42,
      nested: { ok: true },
    });
    assert.equal(
      response.blocks[0].metadata.diagnostics.code,
      "UNKNOWN_BLOCK_TYPE",
    );
  });

  it("preserves nested unknown objects and arrays while bounding long values and unsafe keys", () => {
    const unsafe = JSON.parse(
      '{"type":"future_chart","object":{"rows":[{"values":[1,{"label":"nested"}]}]},"__proto__":{"polluted":true},"password":"do-not-expose"}',
    );
    const response = normalize([
      unsafe,
      {
        type: "future_text",
        value: "x".repeat(12_000),
      },
    ]);

    assert.deepEqual(response.blocks[0].content.object.rows[0].values, [
      1,
      { label: "nested" },
    ]);
    assert.equal(Object.hasOwn(response.blocks[0].content, "__proto__"), false);
    assert.equal(response.blocks[0].content.password, "[redacted]");
    assert.ok(
      JSON.stringify(response.blocks[1].content).length <= 8_100,
    );
    assert.deepEqual(validateAIResponse(response), []);
  });

  it("keeps a bounded fallback when the block count exceeds the contract limit", () => {
    const response = normalize(
      Array.from({ length: 101 }, (_, index) => ({
        type: "text",
        content: `block-${index}`,
      })),
    );

    assert.equal(response.blocks.length, 100);
    assert.equal(response.blocks[99].status, "error");
    assert.equal(
      response.blocks[99].metadata.diagnostics.code,
      "BLOCK_LIMIT_EXCEEDED",
    );
    assert.equal(response.blocks[99].content.omittedBlockCount, 2);
    assert.deepEqual(validateAIResponse(response), []);
  });

  it("normalizes table rows and chart datasets without mistaking arbitrary JSON for a block", () => {
    const response = normalize([
      {
        type: "table",
        columns: ["Month", "Total"],
        rows: [["May", 12]],
      },
      {
        type: "chart",
        chartType: "column",
        labels: ["May", "June"],
        datasets: [{ label: "Total", data: [12, 14] }],
      },
      { type: "json", data: { ok: true } },
    ]);

    assert.deepEqual(response.blocks[0].content.rows, [
      { column_1: "May", column_2: 12 },
    ]);
    assert.equal(response.blocks[0].content.columns[0].label, "Month");
    assert.equal(response.blocks[1].content.chartType, "bar");
    assert.deepEqual(response.blocks[1].content.data, [
      { label: "May", series_1: 12 },
      { label: "June", series_1: 14 },
    ]);

    const plainJson = normalizeAIResponse(
      { structuredOutput: '{"arbitrary":"object"}' },
      { messageId: "json", requestId: "request" },
    );
    assert.equal(plainJson.blocks[0].status, "error");
    assert.equal(plainJson.blocks[0].error.code, "JSON_NOT_A_BLOCK");
  });

  it("repairs extra form fields, table alignment, custom props, and table-shaped grids", () => {
    const response = normalize([
      {
        type: "form",
        title: "Personality test",
        description: "Answer these questions.",
        fields: [
          {
            fieldType: "text",
            name: "name",
            label: "Name",
            extra: "ignored",
          },
        ],
        'description": ': "malformed extra key",
      },
      {
        type: "table",
        title: "Scores",
        columns: [{ key: "trait", label: "Trait", align: "diagonal", extra: true }],
        rows: [{ trait: "Openness" }],
      },
      {
        type: "custom",
        component: "InfoCard",
        props: {
          title: "About",
          body: "Display-only information.",
          variant: "muted",
          extra: "ignored",
        },
      },
      {
        type: "grid",
        title: "Scoring",
        columns: [{ key: "trait", label: "Trait" }],
        rows: [{ trait: "Openness" }],
      },
      { type: "text", content: "Healthy sibling" },
    ]);

    assert.equal(response.status, "complete");
    assert.deepEqual(
      response.blocks.map((block) => [block.type, block.status]),
      [
        ["form", "complete"],
        ["table", "complete"],
        ["custom", "complete"],
        ["table", "complete"],
        ["text", "complete"],
      ],
    );
    assert.equal(response.blocks[0].content.fields[0].name, "name");
    assert.deepEqual(response.blocks[0].content.fields[0].extra, undefined);
    assert.ok(
      response.blocks[0].metadata.diagnostics.changes.some(
        (change) => change.code === "UNKNOWN_FIELD_IGNORED",
      ),
    );
    assert.equal(response.blocks[1].content.columns[0].align, "left");
    assert.deepEqual(response.blocks[2].content.props, {
      title: "About",
      body: "Display-only information.",
    });
    assert.ok(
      response.blocks[2].metadata.diagnostics.changes.some(
        (change) =>
          change.code === "UNKNOWN_FIELD_IGNORED" &&
          change.preservedValue === "ignored",
      ),
    );
    assert.equal(response.blocks[3].content.rows[0].trait, "Openness");
    assert.deepEqual(validateAIResponse(response), []);
  });

  it("normalizes legacy flat props for registered custom components only", () => {
    const response = normalize([
      {
        type: "custom",
        component: "StatCard",
        props: { label: "فروش امروز", value: 125 },
      },
      {
        type: "custom",
        component: "StatCard",
        label: "فروش امروز",
        value: 125,
        unknown: "not a prop",
      },
      { type: "custom", component: "StatCard" },
      {
        type: "custom",
        component: "StatCard",
        props: "invalid",
        label: "فروش امروز",
        value: 125,
      },
      {
        type: "custom",
        id: "system-custom",
        status: "error",
        metadata: { internal: true },
        component: "StatCard",
        label: "سیستمی",
        value: 2,
      },
      { type: "text", content: "unchanged" },
      {
        type: "card",
        title: "Existing card",
        children: [{ type: "text", content: "Card body" }],
      },
      {
        type: "grid",
        columns: 2,
        children: [{ type: "text", content: "Grid child" }],
      },
    ]);

    const [standard, flat, missing, invalidProps, systemFields, text, card, grid] =
      response.blocks;
    assert.equal(standard.status, "complete");
    assert.deepEqual(standard.content.props, {
      label: "فروش امروز",
      value: 125,
    });
    assert.deepEqual(standard.metadata, {});

    assert.equal(flat.status, "complete");
    assert.deepEqual(flat.content.props, {
      label: "فروش امروز",
      value: 125,
    });
    const flatDiagnostic = flat.metadata.diagnostics.changes.find(
      (change) => change.code === "CUSTOM_FLAT_PROPS",
    );
    assert.equal(flatDiagnostic.component, "StatCard");
    assert.equal(
      flatDiagnostic.message,
      "Flat custom component fields were moved into props.",
    );
    assert.ok(
      flat.metadata.diagnostics.changes.some(
        (change) =>
          change.code === "UNKNOWN_FIELD_IGNORED" &&
          change.path[0] === "unknown",
      ),
    );

    assert.equal(missing.status, "error");
    assert.equal(
      missing.metadata.diagnostics.validationCode,
      "PROPS_MUST_BE_OBJECT",
    );

    assert.equal(invalidProps.status, "complete");
    assert.deepEqual(invalidProps.content.props, {
      label: "فروش امروز",
      value: 125,
    });
    assert.ok(
      invalidProps.metadata.diagnostics.changes.some(
        (change) => change.code === "CUSTOM_FLAT_PROPS",
      ),
    );

    assert.equal(systemFields.id, "system-custom");
    assert.equal(systemFields.status, "complete");
    assert.deepEqual(systemFields.content.props, {
      label: "سیستمی",
      value: 2,
    });
    assert.equal(text.content, "unchanged");
    assert.equal(card.status, "complete");
    assert.equal(card.content.children[0].content, "Card body");
    assert.equal(grid.status, "complete");
    assert.equal(grid.content.children[0].content, "Grid child");
    assert.deepEqual(validateAIResponse(response), []);
  });

  it("coerces a card that carries form fields into a form block", () => {
    const response = normalize([
      {
        type: "card",
        title: "آزمون نمونه",
        description: "گزینه را انتخاب کنید.",
        fields: [
          {
            fieldType: "select",
            name: "q1",
            label: "سؤال ۱",
            options: [
              { value: "1", label: "بله" },
              { value: "2", label: "خیر" },
            ],
          },
        ],
        submitLabel: "ارسال",
      },
    ]);

    assert.equal(response.blocks[0].status, "complete");
    assert.equal(response.blocks[0].type, "form");
    assert.equal(response.blocks[0].content.title, "آزمون نمونه");
    assert.equal(response.blocks[0].content.fields[0].name, "q1");
    assert.deepEqual(validateAIResponse(response), []);
  });

  it("keeps a form with valid fields when an unsupported field must be omitted", () => {
    const response = normalize([
      {
        type: "form",
        title: "Questionnaire",
        fields: [
          { fieldType: "file", name: "upload", label: "Upload" },
          { fieldType: "text", name: "name", label: "Name" },
        ],
      },
      { type: "text", content: "The rest of the response remains." },
    ]);

    assert.equal(response.blocks[0].status, "complete");
    assert.deepEqual(
      response.blocks[0].content.fields.map((field) => field.name),
      ["name"],
    );
    assert.match(response.blocks[0].content.description, /فیلدهای ناسازگار/);
    assert.equal(response.blocks[1].content, "The rest of the response remains.");
    assert.deepEqual(validateAIResponse(response), []);
  });

  it("preserves mixed text, fenced code, and structured block order", () => {
    const response = normalizeAIResponse(
      {
        parts: [
          {
            kind: "text",
            text: 'Start <script>alert(1)</script>\n```ts\nconst ok = true;\n```\nEnd',
          },
          {
            kind: "structured_output",
            name: "submit_content_blocks",
            arguments: {
              blocks: [
                {
                  type: "table",
                  columns: [{ key: "x", label: "X" }],
                  rows: [{ x: 1 }],
                },
              ],
            },
          },
        ],
      },
      { messageId: "mixed", requestId: "request" },
    );

    assert.deepEqual(
      response.blocks.map((block) => block.type),
      ["text", "code", "text", "table"],
    );
    assert.ok(response.blocks[0].content.includes("&lt;script&gt;"));
  });

  it("caps nested composition nodes without dropping later root blocks", () => {
    const response = normalize([
      ...Array.from({ length: 9 }, (_, cardIndex) => ({
        type: "card",
        title: `Card ${cardIndex}`,
        children: Array.from({ length: 12 }, (_, childIndex) => ({
          type: "text",
          content: `Card ${cardIndex} child ${childIndex}`,
        })),
      })),
      { type: "text", content: "Last healthy root" },
    ]);

    function countNodes(blocks) {
      return blocks.reduce(
        (count, block) =>
          count +
          1 +
          (Array.isArray(block.content?.children)
            ? countNodes(block.content.children)
            : 0),
        0,
      );
    }

    assert.equal(response.status, "complete");
    assert.equal(response.blocks.at(-1).content, "Last healthy root");
    assert.ok(countNodes(response.blocks) <= 100);
    assert.ok(
      response.metadata.extensions.normalizationWarnings.includes(
        "COMPOSITION_NODE_LIMIT",
      ),
    );
    assert.deepEqual(validateAIResponse(response), []);
  });

  it("ignores unsupported provider function calls without exposing an execution path", () => {
    const response = normalizeAIResponse(
      {
        parts: [
          {
            kind: "structured_output",
            name: "delete_everything",
            arguments: { target: "test" },
          },
        ],
      },
      { messageId: "tool", requestId: "request" },
    );
    assert.equal(response.status, "complete");
    assert.equal(response.blocks[0].type, "unknown");
    assert.equal(response.blocks[0].error.code, "EMPTY_MODEL_OUTPUT");
  });

  it("preserves malformed structured output arguments as an error block", () => {
    const response = normalizeAIResponse(
      {
        parts: [
          {
            kind: "structured_output",
            name: "submit_content_blocks",
            arguments: '{"blocks":',
          },
        ],
      },
      { messageId: "malformed-tool", requestId: "request" },
    );
    assert.equal(response.status, "complete");
    assert.equal(response.blocks[0].status, "error");
    assert.equal(response.blocks[0].error.code, "MALFORMED_STRUCTURED_OUTPUT");
    const raw = response.blocks[0].content;
    assert.ok(
      (typeof raw === "string" ? raw : raw.preview).includes('"blocks":'),
    );
  });

  it("accepts valid card blocks with nested children", () => {
    const response = normalize([
      {
        type: "card",
        title: "Summary",
        children: [{ type: "text", content: "Body copy" }],
      },
    ]);
    assert.equal(response.blocks.length, 1);
    assert.equal(response.blocks[0].status, "complete");
    assert.equal(response.blocks[0].content.title, "Summary");
    assert.deepEqual(validateAIResponse(response), []);
  });

  it("coerces flat KPI fields on card into a StatCard child", () => {
    const response = normalize([
      {
        type: "card",
        title: "Inflation",
        value: "44%",
        label: "CPI",
        trend: "+2%",
      },
    ]);
    assert.equal(response.blocks[0].status, "complete");
    const { content, metadata } = response.blocks[0];
    assert.equal(content.title, "Inflation");
    assert.equal(content.children.length, 1);
    const statChild = content.children[0];
    assert.equal(statChild.status, "complete");
    assert.equal(statChild.type, "custom");
    assert.deepEqual(statChild.content, {
      component: "StatCard",
      props: {
        label: "CPI",
        value: "44%",
        trend: "+2%",
      },
    });
    assert.ok(
      metadata.diagnostics.changes.some(
        (change) => change.code === "CARD_FLAT_KPI_COERCED",
      ),
    );
    assert.deepEqual(validateAIResponse(response), []);
  });

  it("keeps card without children and without KPI fields invalid", () => {
    const response = normalize([{ type: "card", title: "Missing children" }]);
    assert.equal(response.blocks[0].status, "error");
    assert.equal(
      response.blocks[0].metadata.diagnostics.validationCode,
      "INVALID_CHILDREN",
    );
  });

  it("isolates invalid card children without invalidating the parent card", () => {
    const response = normalize([
      {
        type: "card",
        title: "Broken child",
        children: [{ type: "text" }],
      },
    ]);
    assert.equal(response.blocks[0].status, "complete");
    assert.equal(response.blocks[0].content.children[0].status, "error");
    assert.deepEqual(validateAIResponse(response), []);
  });

  it("rejects card blocks when children are not an array", () => {
    const response = normalize([
      {
        type: "card",
        title: "Broken child",
        children: "not-an-array",
      },
    ]);
    assert.equal(response.blocks[0].status, "error");
    assert.equal(
      response.blocks[0].metadata.diagnostics.validationCode,
      "INVALID_CHILDREN",
    );
  });

  it("records unknown fields when coercing flat KPI cards", () => {
    const response = normalize([
      {
        type: "card",
        title: "Users",
        value: 120,
        label: "Active",
        extraMetric: "ignored-but-logged",
      },
    ]);
    assert.equal(response.blocks[0].status, "complete");
    assert.ok(
      response.blocks[0].metadata.diagnostics.changes.some(
        (change) =>
          change.code === "UNKNOWN_FIELD_IGNORED" &&
          change.path[0] === "extraMetric",
      ),
    );
  });

  it("keeps dashboard compositions valid when one nested card is invalid", () => {
    const response = normalize([
      {
        type: "grid",
        columns: 2,
        children: [
          { type: "card", title: "Users", value: 42, label: "DAU" },
          { type: "card", title: "Broken" },
          {
            type: "card",
            title: "Note",
            children: [{ type: "text", content: "Healthy" }],
          },
        ],
      },
    ]);
    assert.equal(response.blocks[0].status, "complete");
    const children = response.blocks[0].content.children;
    assert.equal(children[0].status, "complete");
    assert.equal(children[0].content.children[0].type, "custom");
    assert.equal(
      children[0].content.children[0].content.component,
      "StatCard",
    );
    assert.equal(children[1].status, "error");
    assert.equal(
      children[1].metadata.diagnostics.validationCode,
      "INVALID_CHILDREN",
    );
    assert.equal(children[2].status, "complete");
    assert.deepEqual(validateAIResponse(response), []);
  });

  it("rejects unsupported schema versions and invalid normalized envelopes", () => {
    assert.throws(
      () =>
        normalizeAIResponse(
          { structuredOutput: { schemaVersion: "2.0", blocks: [] } },
          { messageId: "v2", requestId: "request" },
        ),
      { code: "UNSUPPORTED_SCHEMA_VERSION" },
    );

    const invalid = normalize([
      { type: "text", content: "ok" },
    ]);
    invalid.blocks[0].id = "duplicate";
    invalid.blocks.push({ ...invalid.blocks[0] });
    assert.ok(
      validateAIResponse(invalid).some(
        (issue) => issue.code === "DUPLICATE_BLOCK_ID",
      ),
    );
  });
});
