/**
 * Merges the declarations of one symbol.
 *
 * - **Which one counts:** for classes and enums, the definition. For anything else, one that stands in its own class
 *   or namespace, rather than a friend or an out-of-class definition; among those, the first with documentation.
 *   Default values and names of parameters that only another declaration has are added.
 * - **Documentation:** the comments of all declarations are joined, those in the own class or namespace first. See
 *   `Documents` in `documents.ts`.
 */
import type { Suppressed, SuppressionRule } from "../model.ts";
import type { ResolvedOptions } from "../options.ts";
import type { RawDecl, RawProgram, SourceRange, SymbolKind, Token } from "../raw.ts";
import type { Attachments, Membership, Part } from "./attach.ts";
import { withDefaults } from "./defaults.ts";
import { isInline } from "./inline.ts";
import type { SourceText } from "./source.ts";
import { push } from "./tree.ts";

export interface Entity {
  id: string;
  /** In order of precedence. */
  decls: RawDecl[];
  /** The declaration that is shown. Its `qualifiedName` is the one to show, as in `Symbol`; those in `decls` have all. */
  main: RawDecl;
  parts: Part[];
  isDocumented: boolean;
  /** `@internal`, without anything before it. */
  isInternal: boolean;
  location: SourceRange;
  /** The declaration whose header people should include. */
  included: RawDecl;
  groups: Membership["groups"];
  /** Ids of the classes that have it as a friend. */
  friendOf: string[];
  section: string | null;
  children: Entity[];
  /** The scope before its name: `parent`, or one further out when that is an inline namespace. See `inline.ts`. */
  scope: Entity | null;
  /** An inline namespace that has no page, because everything in it is shown in the scope around it. */
  isLeftOut: boolean;
  /** Why it is hidden; null when it isn't. */
  rule: SuppressionRule | null;
  /** Names of its parameters, in any of its declarations. */
  params: Set<string>;
  /** Names of its template parameters. */
  tparams: Set<string>;
  /** From all those names to the ones that are shown. */
  names: Names;
}

export type Names = NonNullable<Part["names"]>;

const TAGS: ReadonlySet<SymbolKind> = new Set(["class", "struct", "union", "enum"]);
const CLASSES: ReadonlySet<SymbolKind> = new Set(["class", "struct", "union"]);
const CALLABLE: ReadonlySet<SymbolKind> = new Set([
  "function", "method", "constructor", "destructor", "conversion", "deduction-guide", "macro",
]);
export const isTag = (kind: SymbolKind): boolean => TAGS.has(kind);
export const isClass = (kind: SymbolKind): boolean => CLASSES.has(kind);
export const isCallable = (kind: SymbolKind): boolean => CALLABLE.has(kind);
/** For these, a unit at the end of the brief description counts. */
export const isMeasured = (kind: SymbolKind): boolean => ["variable", "field", "enumerator"].includes(kind);

export const hasDocs = ({ entry }: Part): boolean => entry.docs !== null || entry.copies.length > 0;

/** Whether a comment has `@internal` without anything before it. One is enough to hide something, whatever others say. */
export const hides = (part: Part): boolean => part.entry.internal !== null && !part.param && !hasDocs(part);

/** The text of some tokens, as written. */
export const textOf = (tokens: readonly Token[]): string => tokens.map(({ text }) => text).join("");

/** Code without the spaces that mean nothing, as in `const T &`. */
export const squeeze = (code: string): string => code.replace(/\s+/g, " ").trim().replace(/(?<!\w) | (?!\w)/g, "");

/** In the order of the program. */
export function mergeDeclarations(program: RawProgram, attached: Attachments, sources: ReadonlyMap<string, SourceText>): Map<string, Entity> {
  const byId = new Map<string, RawDecl[]>();
  for (const decl of program.decls) push(byId, decl.id, decl);
  const entities = new Map<string, Entity>();
  for (const [id, decls] of byId) entities.set(id, merge(id, decls, byId, attached, sources));
  for (const entity of entities.values()) {
    entity.scope = entities.get(entity.main.parent ?? "") ?? null;
    entity.scope?.children.push(entity);
  }
  return entities;
}

/** The names of the template parameters of the classes that a declaration stands in. */
function outerNames(decl: RawDecl, byId: ReadonlyMap<string, RawDecl[]>): Set<string> {
  const names = new Set<string>();
  const isAround = ({ range: { file, start, end } }: RawDecl): boolean => file === decl.range.file && start <= decl.range.start && decl.range.end <= end;
  for (let scope = byId.get(decl.parent ?? "")?.find(isAround); scope; scope = byId.get(scope.parent ?? "")?.find(isAround)) {
    for (const { name } of scope.templateParams) if (name !== null) names.add(name);
  }
  return names;
}

function merge(id: string, written: readonly RawDecl[], byId: ReadonlyMap<string, RawDecl[]>, attached: Attachments, sources: ReadonlyMap<string, SourceText>): Entity {
  const membershipOf = (decl: RawDecl): Membership => attached.memberships.get(decl) as Membership;
  const partsOf = (decl: RawDecl): Part[] => attached.decls.get(decl) ?? [];
  const rank = (decl: RawDecl): number => (decl.isFriend ? 2 : membershipOf(decl).isHome ? 0 : 1);
  const decls = written.toSorted((a, b) => rank(a) - rank(b));
  const [first] = decls as [RawDecl];
  const documented = decls.find((decl) => partsOf(decl).some(hasDocs));
  const definition = written.find(({ isDefinition }) => isDefinition);
  const shown = isTag(first.kind) ? definition : decls.find((decl) => rank(decl) === rank(first) && partsOf(decl).some(hasDocs));
  const own = shown ?? first;
  const main = withDefaults(own, decls, outerNames(own, byId), sources);

  const named = first.kind === "namespace" ? (attached.namespaces.get(first.qualifiedName) ?? []) : [];
  const parts = [...decls.flatMap((decl) => partsOf(decl).map((part) => ({ ...part, names: namesIn([decl], main) }))), ...named];
  const ownGroups = parts.flatMap(({ entry }) => entry.groups.map(({ id: group, ...position }) => ({ id: group, position, file: entry.range.file })));
  const isDocumented = parts.some(hasDocs);
  // But a namespace is not hidden by a comment about the part of it that is in one header.
  return {
    id, decls, main, parts, isDocumented,
    isInternal: parts.some(hides) && !(first.kind === "namespace" && isDocumented),
    location: (documented ?? definition ?? main).range,
    // A definition with `inline` may be in a header of its own, which the one with the declaration includes.
    included: (isTag(first.kind) ? definition : decls.find((decl) => rank(decl) === rank(first) && !decl.isDefinition)) ?? first,
    groups: ownGroups.length > 0 ? ownGroups : decls.flatMap((decl) => membershipOf(decl).groups),
    friendOf: [...new Set(decls.flatMap((decl) => membershipOf(decl).friendOf ?? []))],
    section: decls.map((decl) => membershipOf(decl).section).find((section) => section !== null) ?? null,
    children: [],
    scope: null,
    isLeftOut: false,
    rule: null,
    params: new Set(decls.flatMap(({ params }) => params.flatMap(({ name }) => name ?? []))),
    tparams: new Set(decls.flatMap(({ templateParams }) => templateParams.flatMap(({ name }) => name ?? []))),
    names: namesIn([main, ...decls], main),
  };
}

/** From the names in some declarations to those in the one that is shown. A pack can also be written with its dots. */
function namesIn(decls: readonly RawDecl[], main: RawDecl): Names {
  const collect = (get: (decl: RawDecl) => { name: string | null; isPack: boolean }[]): Map<string, string> => {
    const names = new Map<string, string>();
    const shown = get(main);
    for (const decl of decls) {
      for (const [i, { name, isPack }] of get(decl).entries()) {
        if (name === null) continue;
        const own = shown[i]?.name ?? name;
        for (const written of isPack ? [name, `${name}...`] : [name]) if (!names.has(written)) names.set(written, own);
      }
    }
    return names;
  };
  return {
    params: collect(({ params }) => params.map(({ name, type }) => ({ name, isPack: textOf(type).endsWith("...") }))),
    tparams: collect(({ templateParams }) => templateParams),
  };
}

// -------------------------------------------------------------- visibility

interface VisibilityOptions extends Pick<ResolvedOptions, "namespaces" | "include"> {
  /** Ids of the classes with a using declaration that has documentation. */
  withUsings: ReadonlySet<string>;
}

/** Decides which symbols are hidden, and by which rule: SPEC.md sections 3 and 5. In the order of the program. */
export function suppress(entities: ReadonlyMap<string, Entity>, { namespaces, include, withUsings }: VisibilityOptions): Map<string, SuppressionRule> {
  const rules = new Map<string, SuppressionRule>();
  // The full name of something anonymous is that of the scope around it.
  const isListed = ({ qualifiedName, kind, isAnonymous }: RawDecl): boolean =>
    namespaces.some((name) =>
      name === "::" || qualifiedName.startsWith(`${name}::`) || (qualifiedName === name && (kind === "namespace" || isAnonymous)));

  const ruleOf = ({ main, parts, isInternal }: Entity): SuppressionRule | null => {
    // A macro is in no namespace, so it only counts when a comment is about it, if only with `@ingroup`.
    if (!isListed(main) && !(main.kind === "macro" && parts.length > 0)) return "outside-namespaces";
    const parent = rules.get(main.parent ?? "");
    if (parent !== undefined && parent !== "outside-namespaces") return "hidden-parent";
    if (main.kind === "namespace") {
      if (main.isAnonymous) return "anonymous";
      if (include.internalNamespaces.includes(main.name) || include.internalNamespaces.includes(main.qualifiedName)) return "internal-namespace";
    }
    if (isInternal) return "internal-command";
    if (main.access === "private" && !include.private) return "private";
    if (main.access === "protected" && !include.protected) return "protected";
    return null;
  };
  // Parents before children.
  const decide = (entity: Entity): void => {
    const rule = ruleOf(entity);
    if (rule) rules.set(entity.id, rule);
    entity.children.forEach(decide);
  };
  for (const entity of entities.values()) if (!entities.has(entity.main.parent ?? "")) decide(entity);
  hideVersions(entities, rules);

  if (!include.undocumented) {
    // Children first: a class stays when something in it is documented, and an enum keeps all its enumerators.
    const keep = (entity: Entity): boolean => {
      if (rules.has(entity.id)) return false;
      const kept = entity.children.filter(keep);
      const { kind } = entity.main;
      if (kind === "namespace" || entity.isDocumented || kept.length > 0 || withUsings.has(entity.id)) return true;
      if (kind !== "enumerator") rules.set(entity.id, "undocumented");
      return false;
    };
    const hideRest = (entity: Entity): void => {
      const isHidden = rules.has(entity.id) && rules.get(entity.id) !== "outside-namespaces";
      for (const child of entity.children) {
        if (isHidden && (!rules.has(child.id) || rules.get(child.id) === "undocumented")) rules.set(child.id, "hidden-parent");
        hideRest(child);
      }
    };
    const top = [...entities.values()].filter(({ main }) => {
      const parent = main.parent ?? "";
      return !entities.has(parent) || rules.get(parent) === "outside-namespaces";
    });
    top.forEach(keep);
    top.forEach(hideRest);
  }
  for (const entity of entities.values()) entity.rule = rules.get(entity.id) ?? null;
  return rules;
}

/** Hides the specialisations and guides of hidden templates, which have the same name but another parent. */
function hideVersions(entities: ReadonlyMap<string, Entity>, rules: Map<string, SuppressionRule>): void {
  const templates = new Map([...entities.values()].flatMap(({ id, main }) => (isClass(main.kind) && main.specializationArgs === null ? [[main.qualifiedName, id]] : [])));
  const versions = [...entities.values()].flatMap((entity) => {
    const { kind, specializationOf, qualifiedName } = entity.main;
    const template = kind === "deduction-guide" ? templates.get(qualifiedName) : specializationOf;
    return template ? [{ entity, template }] : [];
  });
  const hide = ({ id, children }: Entity): void => {
    if (!rules.has(id)) rules.set(id, "hidden-parent");
    children.forEach(hide);
  };
  // Hiding one can hide the template of another, so go on until nothing changes.
  for (let count = -1; count !== rules.size;) {
    count = rules.size;
    for (const { entity, template } of versions) {
      const rule = rules.get(template);
      if (rule !== undefined && rule !== "outside-namespaces" && !rules.has(entity.id)) hide(entity);
    }
  }
}

export function listSuppressed(entities: ReadonlyMap<string, Entity>, rules: ReadonlyMap<string, SuppressionRule>): Suppressed[] {
  return [...entities.values()].flatMap(({ id, main, decls: [first] }) => {
    const rule = rules.get(id);
    if (!rule) return [];
    const { qualifiedName } = first as RawDecl;
    const own = main.isAnonymous ? `${qualifiedName === "" ? "" : "::"}(${main.kind})` : (main.specializationArgs ?? "");
    return [{ id, qualifiedName: qualifiedName + own, kind: main.kind, rule, ...(isInline(main) ? { isInline: true as const } : {}) }];
  });
}
