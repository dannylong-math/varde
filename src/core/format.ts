/** Problems as text, for logs. */
import type { Problem } from "./model.ts";

/** `include/a.hpp:12: message (rule)`, with the suggestion on a line of its own. */
export function formatProblem({ rule, message, suggestion, file, line }: Problem): string {
  const place = file === null ? "" : line > 0 ? `${file}:${line}: ` : `${file}: `;
  return `${place}${message} (${rule})${suggestion === null ? "" : `\n    ${suggestion}`}`;
}
