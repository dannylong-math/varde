/** What to say about a name that leads nowhere, in a comment or in a guide. */
import type { Entity } from "./entities.ts";
import type { Resolution } from "./lookup.ts";

export const MISSES: Readonly<Record<Exclude<Resolution["kind"], "found" | "ambiguous">, string>> = {
  none: "matches nothing",
  parameter: "is a parameter, and those are not linked",
  hidden: "is hidden, so nothing can link to it",
};

/** Names of visible symbols that someone may have meant. */
export function suggestName(query: string, visible: readonly Entity[]): string {
  const [last] = /[\p{L}_][\p{L}\p{N}_]*(?=\W*(?:\(.*)?$)/su.exec(query) ?? [];
  const similar = visible.filter(({ main }) => main.name === last);
  const names = [...new Set(similar.map(({ main }) => main.qualifiedName))].filter((name) => name !== query).slice(0, 3);
  if (names.length > 0) return `Write the full name, such as ${names.join(" or ")}`;
  return "Correct the name, or put it in backticks if it needs no link";
}
