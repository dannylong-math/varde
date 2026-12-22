/** Decides which `@name` blocks and groups are families, and what is in them: SPEC.md section 7.2. */
import type { Problem } from "../model.ts";
import type { ResolvedOptions } from "../options.ts";
import type { SymbolKind } from "../raw.ts";
import type { GroupDraft, SectionDraft } from "./attach.ts";
import { type Entity, isClass } from "./entities.ts";
import { push } from "./tree.ts";

/** A family, by the marker that made it. */
export type Family = { type: "name" | "group"; id: string };

export interface Families {
  names: ReadonlySet<string>;
  groups: ReadonlySet<string>;
  /** The family whose page shows a symbol, for those that are on one. By id of the symbol. */
  of: ReadonlyMap<string, Family>;
  problems: Problem[];
}

const FAMILY_KINDS: ReadonlySet<SymbolKind> = new Set(["function", "variable", "type-alias", "macro"]);

/**
 * @param visible The visible symbols, in the order of the program.
 * @param groupsOf The defined groups that a symbol is in.
 */
export function findFamilies(
  visible: readonly Entity[],
  groupsOf: (entity: Entity) => string[],
  drafts: { groups: ReadonlyMap<string, GroupDraft>; sections: readonly SectionDraft[] },
  options: ResolvedOptions["families"],
): Families {
  const names = new Set(
    drafts.sections
      .filter(({ id, scope }) =>
        options.names && (scope === null || scope.kind === "namespace") &&
        visible.some(({ section, main }) => section === id && main.kind === "function"))
      .map(({ id }) => id),
  );
  const members = new Map<string, Entity[]>();
  for (const entity of visible) for (const id of groupsOf(entity)) push(members, id, entity);
  const isParent = (id: string): boolean => [...drafts.groups.values()].some(({ parents }) => parents.some((parent) => parent.id === id));
  const isFamily = ({ id, parents }: GroupDraft): boolean => {
    if (options.groups === "off") return false;
    if (options.groups !== "auto") return options.groups.includes(id);
    const kinds = (members.get(id) ?? []).map(({ main }) => main.kind);
    return parents.some((parent) => drafts.groups.has(parent.id)) && !isParent(id) && kinds.length > 0 && kinds.every((kind) => FAMILY_KINDS.has(kind));
  };
  const groups = new Set([...drafts.groups.values()].filter(isFamily).map(({ id }) => id));

  const titleOf = ({ type, id }: Family): string =>
    type === "name" ? `@name ${(drafts.sections.find((section) => section.id === id) as SectionDraft).title}` : `@ingroup ${id}`;
  const markersOf = (entity: Entity): Family[] => [
    ...(entity.section !== null && names.has(entity.section) ? [{ type: "name" as const, id: entity.section }] : []),
    ...groupsOf(entity).filter((id) => groups.has(id)).map((id) => ({ type: "group" as const, id })),
  ];
  const of = new Map<string, Family>();
  const problems: Problem[] = [];
  const conflict = ({ location: { file, line, column } }: Entity, message: string, suggestion: string): unknown =>
    problems.push({ rule: "family-conflict", severity: "warning", message, suggestion, file, line, column });

  const twice = (entity: Entity, first: Family, second: Family): unknown =>
    conflict(entity, `${entity.main.qualifiedName} is in two families, ${titleOf(first)} and ${titleOf(second)}. The first one is used`, "Keep one of the two markers");

  const overloads = new Map<string, Entity[]>();
  for (const entity of visible) {
    const { kind, qualifiedName } = entity.main;
    // Classes, concepts and what is in them have pages of their own.
    if (kind === "function") push(overloads, qualifiedName, entity);
    else if (!isClass(kind)) {
      const [family, other] = markersOf(entity);
      if (family) of.set(entity.id, family);
      if (family && other) twice(entity, family, other);
    }
  }
  for (const [name, set] of overloads) {
    const marked = set.map((entity) => ({ entity, markers: markersOf(entity) }));
    const all = marked.flatMap(({ entity, markers }) => markers.map((family) => ({ entity, family })));
    const chosen = all.find(({ family }) => family.type === "name") ?? all[0];
    if (!chosen) continue;
    for (const { id } of set) of.set(id, chosen.family);
    const other = all.find(({ family }) => family.id !== chosen.family.id || family.type !== chosen.family.type);
    const stray = marked.find(({ entity, markers }) => markers.length === 0 && entity.isDocumented);
    if (other) {
      twice(other.entity, chosen.family, other.family);
    } else if (stray) {
      conflict(stray.entity, `This overload of ${name} is shown in the family ${titleOf(chosen.family)}, as another one is in it`, "Put all overloads in the family");
    }
  }
  if (Array.isArray(options.groups)) {
    for (const id of options.groups.filter((one) => !drafts.groups.has(one))) {
      problems.push({
        rule: "unresolved-link", severity: "warning", message: `There is no group ${id} in the headers`,
        suggestion: "Correct `families.groups`, or define the group with @defgroup", file: null, line: 0, column: 0,
      });
    }
  }
  return { names, groups, of, problems };
}
