/** Which problems stop a build: the `strict` option of SPEC.md section 5. */
import type { Problem, RuleName } from "./model.ts";
import type { ResolvedOptions } from "./options.ts";

/**
 * With these, a page says something wrong, or lacks something that its author wrote or that Clang found. The others
 * are advice: the pages are right, but the comments could be better, and code that is fine must not break a build.
 */
const SERIOUS: ReadonlySet<RuleName> = new Set([
  "unresolved-link", "param-mismatch", "group-unbalanced", "math-invalid", "unknown-command", "malformed-command",
  "missing-snippet",
]);

/** `isCI`: whether this is an automatic build, and not one on someone's own computer. */
export function stopsBuild({ rule, severity }: Problem, strict: ResolvedOptions["strict"], isCI: boolean): boolean {
  if (strict === "never") return false;
  // A mistake in varde itself. Nobody would look for it in a log.
  if (rule === "invariant") return true;
  return (strict === "always" || isCI) && (severity === "error" || SERIOUS.has(rule));
}

/** `include/a.hpp:12: message (rule)`, with the suggestion on a line of its own. */
export function formatProblem({ rule, message, suggestion, file, line }: Problem): string {
  const place = file === null ? "" : line > 0 ? `${file}:${line}: ` : `${file}: `;
  return `${place}${message} (${rule})${suggestion === null ? "" : `\n    ${suggestion}`}`;
}
