import { AI_RESPONSE_SCHEMA_VERSION } from "../ai-core/content-normalizer.js";
import { extractPlainTextFromLegacyBlocks } from "../ai-core/block-text.js";

export const GENERATIVE_UI_RESPONSE_BLOCKS_FORMAT = "generative_ui_v1";

const MODEL_CONTEXT_BLOCK_SUMMARY_MAX_CHARS = 3_500;
const MODEL_CONTEXT_ASSISTANT_MAX_CHARS = 12_000;
const MODEL_CONTEXT_TEXT_CLIP = 600;
const MODEL_CONTEXT_TABLE_MAX_CHARS = 800;
const MODEL_CONTEXT_TOOL_SUMMARY_MAX = 300;
const MODEL_CONTEXT_COMPOSITE_MAX_DEPTH = 12;

export const packGenerativeUiResponseBlocks = ({
  wireMessage,
  legacyBlocks,
  model,
  usage,
}) => {
  if (!wireMessage && (!legacyBlocks || legacyBlocks.length === 0)) {
    return null;
  }
  const schemaVersion =
    wireMessage?.schemaVersion ?? AI_RESPONSE_SCHEMA_VERSION;
  return {
    format: GENERATIVE_UI_RESPONSE_BLOCKS_FORMAT,
    schemaVersion,
    wireMessage: wireMessage ?? null,
    legacyBlocks: legacyBlocks ?? [],
    model: model ?? null,
    usage: usage ?? null,
    packedAt: new Date().toISOString(),
  };
};

export const legacyBlocksFromStored = (stored) => {
  if (!stored) {
    return null;
  }
  if (Array.isArray(stored)) {
    return stored;
  }
  if (
    stored &&
    typeof stored === "object" &&
    stored.format === GENERATIVE_UI_RESPONSE_BLOCKS_FORMAT
  ) {
    if (Array.isArray(stored.legacyBlocks) && stored.legacyBlocks.length > 0) {
      return stored.legacyBlocks;
    }
    const wire = stored.wireMessage;
    if (
      wire &&
      typeof wire === "object" &&
      Array.isArray(wire.blocks)
    ) {
      return wire.blocks
        .filter((block) => block?.status !== "error")
        .map(wireBlockToLegacy)
        .filter(Boolean);
    }
  }
  return null;
};

export const wireMessageFromStored = (stored) => {
  if (
    stored &&
    typeof stored === "object" &&
    !Array.isArray(stored) &&
    stored.format === GENERATIVE_UI_RESPONSE_BLOCKS_FORMAT &&
    stored.wireMessage &&
    typeof stored.wireMessage === "object"
  ) {
    return stored.wireMessage;
  }
  return null;
};

export const generationMetaFromStored = (stored) => {
  if (!stored || typeof stored !== "object" || Array.isArray(stored)) {
    return null;
  }
  if (stored.format !== GENERATIVE_UI_RESPONSE_BLOCKS_FORMAT) {
    return null;
  }
  if (!stored.model && !stored.usage) {
    return null;
  }
  return {
    model: stored.model ?? null,
    usage: stored.usage ?? null,
    schemaVersion: stored.schemaVersion ?? null,
    packedAt: stored.packedAt ?? null,
  };
};

export const plainTextFromStoredBlocks = (stored, fallbackContent = "") => {
  const legacy = legacyBlocksFromStored(stored);
  const fromBlocks = legacy
    ? collectNestedTextFromLegacyBlocks(legacy).join("\n\n")
    : extractPlainTextFromLegacyBlocks(legacy ?? []);
  return (fromBlocks ?? "").trim() || (fallbackContent ?? "").trim();
};

/** Non-text semantic hints only (no duplicated text block bodies). */
export const summarizeLegacyBlocksForModel = (stored) => {
  const legacy = legacyBlocksFromStored(stored);
  if (!legacy?.length) {
    return "";
  }
  const { semanticLines } = buildModelContextPartsFromLegacy(legacy);
  return clipToMaxChars(
    semanticLines.join("\n"),
    MODEL_CONTEXT_BLOCK_SUMMARY_MAX_CHARS,
  );
};

export const assistantContentForModel = (row) => {
  const legacy = legacyBlocksFromStored(row.responseBlocks);
  if (!legacy?.length) {
    const fallback = (row.content ?? "").trim();
    return clipAssistantContext(
      fallback || "پاسخی از دستیار دریافت نشد.",
    );
  }

  const { textParts, semanticLines } = buildModelContextPartsFromLegacy(legacy);
  mergeContentColumnWithoutDuplicate(textParts, row.content);

  const sections = [];
  if (textParts.length) {
    sections.push(textParts.join("\n\n"));
  }
  if (semanticLines.length) {
    sections.push(semanticLines.join("\n"));
  }

  const combined =
    sections.join("\n\n").trim() || "پاسخی از دستیار دریافت نشد.";
  return clipAssistantContext(combined);
};

function buildModelContextPartsFromLegacy(legacyBlocks) {
  const textParts = [];
  const semanticLines = [];
  const seenText = new Set();

  const addText = (raw) => {
    const normalized = normalizeContextText(raw);
    if (!normalized || seenText.has(normalized)) {
      return;
    }
    seenText.add(normalized);
    textParts.push(
      normalized.length > MODEL_CONTEXT_TEXT_CLIP
        ? `${normalized.slice(0, MODEL_CONTEXT_TEXT_CLIP - 1)}…`
        : normalized,
    );
  };

  const addSemantic = (line) => {
    const trimmed = normalizeContextText(line);
    if (!trimmed || seenText.has(trimmed)) {
      return;
    }
    seenText.add(trimmed);
    semanticLines.push(trimmed);
  };

  const walk = (block, depth = 0) => {
    if (!block || typeof block !== "object" || depth > MODEL_CONTEXT_COMPOSITE_MAX_DEPTH) {
      return;
    }
    const type = block.type ?? "unknown";

    if (type === "text") {
      const text =
        typeof block.content === "string"
          ? block.content
          : block.content?.text;
      addText(text);
      return;
    }

    if (type === "card" || type === "grid" || type === "layout") {
      if (block.title) {
        addText(block.title);
      }
      if (block.description) {
        addText(block.description);
      }
      for (const child of block.children ?? []) {
        walk(child, depth + 1);
      }
      return;
    }

    if (type === "table") {
      addText(extractTableTextForModel(block));
      const title = block.title ? ` «${String(block.title).slice(0, 120)}»` : "";
      const cols = Array.isArray(block.columns) ? block.columns.length : 0;
      const rows = Array.isArray(block.rows) ? block.rows.length : 0;
      addSemantic(`جدول${title}: ${cols} ستون، ${rows} سطر`);
      return;
    }

    if (type === "tool_result") {
      const name = block.toolName ?? "ابزار";
      const summary = String(block.summary ?? "").trim();
      if (summary) {
        const clipped =
          summary.length > MODEL_CONTEXT_TOOL_SUMMARY_MAX
            ? `${summary.slice(0, MODEL_CONTEXT_TOOL_SUMMARY_MAX - 1)}…`
            : summary;
        addSemantic(`[${name}] ${clipped}`);
      }
      return;
    }

    if (type === "form") {
      const title = block.title
        ? String(block.title).slice(0, 200)
        : "فرم";
      const desc = block.description
        ? String(block.description).slice(0, 200)
        : "";
      addSemantic(desc ? `[فرم: ${title}] ${desc}` : `[فرم: ${title}]`);
      return;
    }

    if (type === "chart") {
      const title = block.title ? ` «${String(block.title).slice(0, 120)}»` : "";
      const points = Array.isArray(block.data) ? block.data.length : 0;
      addSemantic(
        `نمودار (${block.chartType ?? "?"})${title}: ${points} نقطه داده`,
      );
      return;
    }

    if (type === "image") {
      addSemantic(`تصویر: ${truncateUrl(block.url)}`);
      return;
    }
    if (type === "video") {
      addSemantic(`ویدیو: ${truncateUrl(block.url)}`);
      return;
    }
    if (type === "pdf") {
      addSemantic(`PDF: ${truncateUrl(block.url)}`);
      return;
    }
    if (type === "code") {
      addSemantic(
        `کد (${block.language ?? "?"}): ${String(block.code ?? "").slice(0, 120)}`,
      );
      return;
    }
    if (type === "math") {
      addSemantic(`فرمول: ${String(block.expression ?? "").slice(0, 120)}`);
      return;
    }
    if (type === "json") {
      addSemantic(
        block.title ? `داده JSON: «${String(block.title).slice(0, 80)}»` : "داده JSON",
      );
      return;
    }
    if (type === "map") {
      addSemantic(
        `نقشه: ${Array.isArray(block.markers) ? block.markers.length : 0} نشانگر`,
      );
      return;
    }
    if (type === "action_button") {
      addSemantic(
        `دکمه نمایشی: ${String(block.label ?? "").slice(0, 120)}`,
      );
      return;
    }
    if (type === "custom") {
      addSemantic(summarizeCustomBlockForModel(block));
      return;
    }

    addSemantic(`بلوک ${type}`);
  };

  for (const block of legacyBlocks) {
    walk(block, 0);
  }

  return { textParts, semanticLines };
}

function collectNestedTextFromLegacyBlocks(legacyBlocks) {
  const { textParts } = buildModelContextPartsFromLegacy(legacyBlocks);
  return textParts;
}

function extractTableTextForModel(block) {
  const parts = [];
  if (block.title) {
    parts.push(String(block.title));
  }
  const columns = Array.isArray(block.columns) ? block.columns : [];
  const labelLine = columns
    .map((c) => c?.label ?? c?.key)
    .filter(Boolean)
    .join(" | ");
  if (labelLine) {
    parts.push(labelLine);
  }
  const rows = Array.isArray(block.rows) ? block.rows : [];
  for (const row of rows.slice(0, 20)) {
    if (row && typeof row === "object") {
      const cells = Object.values(row)
        .map((v) => (v == null ? "" : String(v).trim()))
        .filter(Boolean)
        .join(" | ");
      if (cells) {
        parts.push(cells);
      }
    }
  }
  return clipToMaxChars(parts.join("\n"), MODEL_CONTEXT_TABLE_MAX_CHARS);
}

function summarizeCustomBlockForModel(block) {
  const component = block.component ?? "custom";
  const props = block.props && typeof block.props === "object" ? block.props : {};
  if (component === "StatCard" && (props.label || props.value != null)) {
    const hint = props.hint ? ` (${props.hint})` : "";
    return `شاخص ${props.label ?? "—"}: ${props.value ?? "—"}${hint}`;
  }
  if (component === "InfoCard" && (props.title || props.body)) {
    return `کارت ${props.title ?? "—"}: ${String(props.body ?? "").slice(0, 120)}`;
  }
  if (component === "ProgressCard" && props.title) {
    return `پیشرفت ${props.title}`;
  }
  return `بلوک سفارشی ${component}`;
}

function mergeContentColumnWithoutDuplicate(textParts, content) {
  const column = normalizeContextText(content);
  if (!column) {
    return;
  }
  const joined = textParts.join("\n\n");
  if (joined === column || joined.includes(column)) {
    return;
  }
  if (column.includes(joined) && joined.length > 0) {
    textParts.length = 0;
    textParts.push(
      column.length > MODEL_CONTEXT_TEXT_CLIP
        ? `${column.slice(0, MODEL_CONTEXT_TEXT_CLIP - 1)}…`
        : column,
    );
    return;
  }
  if (!textParts.length) {
    textParts.push(
      column.length > MODEL_CONTEXT_TEXT_CLIP
        ? `${column.slice(0, MODEL_CONTEXT_TEXT_CLIP - 1)}…`
        : column,
    );
  }
}

function normalizeContextText(value) {
  if (value == null) {
    return "";
  }
  return String(value).replace(/\s+/g, " ").trim();
}

function clipToMaxChars(text, max) {
  if (text.length <= max) {
    return text;
  }
  return `${text.slice(0, max - 1)}…`;
}

function clipAssistantContext(text) {
  if (text.length <= MODEL_CONTEXT_ASSISTANT_MAX_CHARS) {
    return text;
  }
  return `${text.slice(0, MODEL_CONTEXT_ASSISTANT_MAX_CHARS - 1)}…`;
}

function truncateUrl(url) {
  if (typeof url !== "string" || !url) {
    return "—";
  }
  return url.length > 120 ? `${url.slice(0, 117)}…` : url;
}

function wireBlockToLegacy(block) {
  if (!block || typeof block !== "object") {
    return null;
  }
  if (block.status === "error") {
    return {
      type: "text",
      content: block.error?.message ?? "Invalid content block.",
    };
  }
  if (block.type === "text") {
    return { type: "text", content: block.content };
  }
  if (
    block.content &&
    typeof block.content === "object" &&
    !Array.isArray(block.content)
  ) {
    return { type: block.type, ...block.content };
  }
  return { type: block.type, content: block.content };
}