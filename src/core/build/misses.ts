/** What to say about a name that leads nowhere, in a comment or in a guide. */
import type { Entity } from "./entities.ts";
import type { Resolution } from "./lookup.ts";

type Miss = Exclude<Resolution, { kind: "found" }>;

/** More names than these don't help to choose one. */
const [MOST_NAMES, MOST_SUGGESTIONS] = [6, 3];

const MISSES: Readonly<Record<Exclude<Miss["kind"], "ambiguous">, string>> = {
  none: "matches nothing",
  parameter: "is a parameter, and those are not linked",
  hidden: "is hidden, so nothing can link to it",
  outside: "is not in one of `namespaces`, so nothing can link to it",
  macro: "is a macro without documentation, so nothing can link to it",
};

export const describeMiss = (query: string, miss: Miss): string =>
  miss.kind === "ambiguous" ? `${query} means several things: ${miss.names.slice(0, MOST_NAMES).join(", ")}${miss.names.length > MOST_NAMES ? ` and ${miss.names.length - MOST_NAMES} more` : ""}` : `${query} ${MISSES[miss.kind]}`;

/** `a, b and c`, or the first ones and how many others there are. */
export function listNames(names: readonly string[], most: number): string {
  const shown = names.length > most ? [...names.slice(0, most), `${names.length - most} more`] : names;
  return shown.length < 2 ? shown.join("") : `${shown.slice(0, -1).join(", ")} and ${shown.at(-1) as string}`;
}

/** Big libraries have thousands of names that lead nowhere, and tens of thousands of symbols. */
export function byName(entities: Iterable<Entity>): Map<string, Entity[]> {
  const names = new Map<string, Entity[]>();
  for (const entity of entities) {
    const { name } = entity.main;
    const known = names.get(name);
    if (known) known.push(entity);
    else names.set(name, [entity]);
  }
  return names;
}

/**
 * What to do about it: write the full name of something visible that its author may have meant, or else `otherwise`.
 * @param visible By their names, see `byName`.
 * @param resolve Says where a name leads that is written in the same place. Only what works is suggested.
 */
export function suggestName(query: string, miss: Miss, visible: ReadonlyMap<string, readonly Entity[]>, resolve: (name: string) => Resolution, otherwise: string): string {
  const [last] = /[\p{L}_][\p{L}\p{N}_]*(?=\W*(?:\(.*)?$)/su.exec(query) ?? [];
  const names = new Set<string>();
  for (const { main: { kind, qualifiedName, specializationArgs } } of visible.get(last as string) ?? []) {
    if (kind === "constructor" || names.size === MOST_SUGGESTIONS) continue;
    const full = qualifiedName + (specializationArgs ?? "");
    // Something further in can have the same name as the first part.
    const works = [full, `::${full}`].find((written) => written !== query && resolve(written).kind === "found");
    if (works !== undefined) names.add(works);
  }
  if (names.size > 0) return `Write the full name, such as ${[...names].join(" or ")}`;
  if (miss.kind === "outside") return `Add its namespace to \`namespaces\` in the options, or ${otherwise}`;
  if (miss.kind === "macro") return `Write a documentation comment before it, or ${otherwise}`;
  return `Correct the name, or ${otherwise}`;
}
