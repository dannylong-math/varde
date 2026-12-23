import type { Inline } from "../model.ts";

/** Running text without its formatting, such as the title of a heading for a list. */
export function plainText(inlines: readonly Inline[]): string {
  return inlines.map((node): string => {
    switch (node.type) {
      case "text":
      case "code":
      case "unknown-command":
        return node.text;
      case "math":
        return node.tex;
      case "image":
        return node.alt;
      case "html":
        return node.html;
      case "break":
        return " ";
      // The number of a citation is not known yet, and a list of titles is no place for it.
      case "citation":
      case "anchor":
        return "";
      default:
        return plainText(node.children);
    }
  }).join("").trim();
}
