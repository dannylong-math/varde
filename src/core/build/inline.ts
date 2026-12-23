/**
 * Leaves inline namespaces out of names, as people do: `fmt::format` stands for `fmt::v12::format`, and still does in the
 * next version. C++ finds both, and so does `Lookup`. SPEC.md section 7.1.
 *
 * What is directly in an inline namespace is shown as in the scope around it, unless that has something else with the
 * same name, or isn't documented itself. Then both keep the names that tell them apart.
 */
import type { SuppressionRule } from "../model.ts";
import type { RawDecl } from "../raw.ts";
import type { Entity } from "./entities.ts";
import { push } from "./tree.ts";

/** Something in a namespace that can also be reached without naming that namespace. */
export const isInline = ({ kind, attributes }: Pick<RawDecl, "kind" | "attributes">): boolean => kind === "namespace" && attributes.includes("inline");

/** For each namespace by id, its name and the one without inline namespaces around it, which is the same for most. */
export type NamespaceNames = ReadonlyMap<string, { full: string; short: string }>;

export function namespaceNames(decls: Iterable<RawDecl>): NamespaceNames {
  const names = new Map<string, { full: string; short: string }>();
  const byId = new Map([...decls].filter(({ kind }) => kind === "namespace").map((decl) => [decl.id, decl]));
  const shortOf = ({ name, parent }: RawDecl): string => {
    let scope = byId.get(parent ?? "");
    while (scope && isInline(scope)) scope = byId.get(scope.parent ?? "");
    return [scope ? shortOf(scope) : "", name].filter(Boolean).join("::");
  };
  for (const [id, decl] of byId) names.set(id, { full: decl.qualifiedName, short: shortOf(decl) });
  return names;
}

/** The full names of the namespaces that a name can mean. */
export const namespacesCalled = (name: string, names: NamespaceNames): string[] =>
  [...new Set([...names.values()].filter(({ full, short }) => name === full || name === short).map(({ full }) => full))];

/** The scope that something is shown in: for an inline namespace without a page, the one around it. */
export function shownScope(scope: Entity | null): Entity | null {
  let shown = scope;
  while (shown?.isLeftOut) ({ scope: shown } = shown);
  return shown;
}

/**
 * Gives every entity its `scope` and shown name. Leaves out the inline namespaces that nothing is shown in any more,
 * unless they have documentation or a place in a group, which needs a page.
 */
export function leaveOutInline(entities: ReadonlyMap<string, Entity>, rules: ReadonlyMap<string, SuppressionRule>, namespaces: readonly string[]): void {
  const parentOf = ({ main }: Entity): Entity | null => entities.get(main.parent ?? "") ?? null;
  const isDocumented = (scope: Entity | null): boolean => (scope ? !rules.has(scope.id) : namespaces.includes("::"));
  // One that is documented without the scope around it needs a page, so its name stays.
  const isLeftOut = (entity: Entity): boolean => isInline(entity.main) && isDocumented(entity) === isDocumented(parentOf(entity));
  /** The scope around an inline namespace, and those around it. */
  const homeOf = (entity: Entity): Entity | null => {
    let scope: Entity | null = entity;
    while (scope && isLeftOut(scope)) scope = parentOf(scope);
    return scope;
  };
  /** What stands in each scope and its inline namespaces, by name. */
  const members = new Map<Entity | null, Map<string, Entity[]>>();
  for (const entity of entities.values()) {
    const parent = parentOf(entity);
    const home = parent && homeOf(parent);
    const names = members.get(home) ?? new Map<string, Entity[]>();
    members.set(home, names);
    push(names, entity.main.name, entity);
  }
  // By name, so that all overloads and specialisations go the same way.
  const isAlone = (entity: Entity, home: Entity | null): boolean =>
    entity.main.isAnonymous || (members.get(home)?.get(entity.main.name) as Entity[]).every((other) => other.main.parent === entity.main.parent);

  const named = new Map<Entity, string>();
  const nameOf = (entity: Entity): string => {
    const known = named.get(entity);
    if (known !== undefined) return known;
    const { scope, main } = entity;
    // The scope of something in a namespace that isn't in the headers is not known.
    const name = main.parent !== null && !entities.has(main.parent) ? main.qualifiedName : [scope ? nameOf(scope) : "", main.name].filter(Boolean).join("::");
    named.set(entity, name);
    return name;
  };
  const used = new Set<Entity | null>();
  for (const entity of entities.values()) {
    const parent = parentOf(entity);
    const home = parent && homeOf(parent);
    entity.scope = home === parent || isAlone(entity, home) ? home : parent;
    if (!rules.has(entity.id)) used.add(entity.scope);
  }
  // Only now, because names go through scopes.
  for (const entity of entities.values()) nameOf(entity);
  for (const entity of entities.values()) {
    entity.isLeftOut = isLeftOut(entity) && !rules.has(entity.id) && !used.has(entity) && !entity.isDocumented && !entity.parts.some(({ entry }) => entry.groups.length > 0);
  }
  for (const [entity, name] of named) entity.main.qualifiedName = name;
}
