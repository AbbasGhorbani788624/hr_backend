/**
 * Plain-text fallback from legacy generative UI blocks ({ type, content, ... }).
 */
export function extractPlainTextFromLegacyBlocks(blocks) {
  if (!Array.isArray(blocks)) {
    return "";
  }
  return blocks
    .map((block) => {
      if (block?.type === "text" && typeof block.content === "string") {
        return block.content;
      }
      if (block?.type === "text" && typeof block?.content?.text === "string") {
        return block.content.text;
      }
      return "";
    })
    .filter(Boolean)
    .join("\n\n")
    .trim();
}