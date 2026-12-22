/**
 * Merges the declarations of one symbol.
 *
 * - **Which one counts:** for classes and enums, the definition. For anything else, one that stands in its own class
 *   or namespace, rather than a friend or an out-of-class definition; among those, the first with documentation.
 *   Default values that only another declaration has are added.
 * - **Documentation:** the comments of all declarations are joined, those in the own class or namespace first. See
 *   `Documents` in `documents.ts`.
 */
import type { Suppressed, SuppressionRule } from "../model.ts";
import type { ResolvedOptions } from "../options.ts";
import type { RawDecl, RawProgram, SourceRange, SymbolKind, Token } from "../raw.ts";
import type { Attachments, Membership, Part } from "./attach.ts";

export interface Entity {
  id: string;
  /** In order of precedence. */
  decls: RawDecl[];
  /** The declaration that is shown. */
  main: RawDecl;
  parts: Part[];
  isDocumented: boolean;
  /** `@internal`, without anything before it. */
  isInternal: boolean;
  location: SourceRange;
  groups: Membership["groups"];
  section: string | null;
  children: Entity[];
  /** Names of its parameters, in any of its declarations. */
  params: Set<string>;
  /** Names of its template parameters. */
  tparams: Set<string>;
}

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

/** The text of some tokens, as written. */
export const textOf = (tokens: readonly Token[]): string => tokens.map(({ text }) => text).join("");

/** Code without the spaces that mean nothing, as in `const T &`. */
export const squeeze = (code: string): string => code.replace(/\s+/g, " ").trim().replace(/(?<!\w) | (?!\w)/g, "");

/** In the order of the program. */
export function mergeDeclarations(program: RawProgram, attached: Attachments): Map<string, Entity> {
  const byId = new Map<string, RawDecl[]>();
  for (const decl of program.decls) byId.set(decl.id, [...(byId.get(decl.id) ?? []), decl]);
  const entities = new Map<string, Entity>();
  for (const [id, decls] of byId) entities.set(id, merge(id, decls, attached));
  for (const entity of entities.values()) entities.get(entity.main.parent ?? "")?.children.push(entity);
  return entities;
}

function merge(id: string, written: readonly RawDecl[], attached: Attachments): Entity {
  const membershipOf = (decl: RawDecl): Membership => attached.memberships.get(decl) as Membership;
  const partsOf = (decl: RawDecl): Part[] => attached.decls.get(decl) ?? [];
  const rank = (decl: RawDecl): number => (decl.isFriend ? 2 : membershipOf(decl).isHome ? 0 : 1);
  const decls = written.toSorted((a, b) => rank(a) - rank(b));
  const [first] = decls as [RawDecl];
  const documented = decls.find((decl) => partsOf(decl).some(hasDocs));
  const definition = written.find(({ isDefinition }) => isDefinition);
  const shown = isTag(first.kind) ? definition : decls.find((decl) => rank(decl) === rank(first) && partsOf(decl).some(hasDocs));
  const main = withDefaults(shown ?? first, decls);

  const named = first.kind === "namespace" ? (attached.namespaces.get(first.qualifiedName) ?? []) : [];
  const parts = [...decls.flatMap(partsOf), ...named];
  const own = parts.flatMap(({ entry }) => entry.groups.map(({ id: group, ...position }) => ({ id: group, position, file: entry.range.file })));
  const isDocumented = parts.some(hasDocs);
  return {
    id, decls, main, parts, isDocumented,
    isInternal: !isDocumented && parts.some(({ entry }) => entry.internal !== null),
    location: (documented ?? definition ?? main).range,
    groups: own.length > 0 ? own : decls.flatMap((decl) => membershipOf(decl).groups),
    section: decls.map((decl) => membershipOf(decl).section).find((section) => section !== null) ?? null,
    children: [],
    params: new Set(decls.flatMap(({ params }) => params.flatMap(({ name }) => name ?? []))),
    tparams: new Set(decls.flatMap(({ templateParams }) => templateParams.flatMap(({ name }) => name ?? []))),
  };
}

/** A default value may be written in only one of the declarations. */
function withDefaults(main: RawDecl, decls: readonly RawDecl[]): RawDecl {
  const params = main.params.map((param, i) => ({ ...param, default: param.default ?? find(decls, (decl) => decl.params[i]?.default) }));
  const templateParams = main.templateParams.map((param, i) => ({
    ...param, default: param.default ?? find(decls, (decl) => decl.templateParams[i]?.default),
  }));
  return { ...main, params, templateParams };
}

function find<T>(decls: readonly RawDecl[], get: (decl: RawDecl) => T | null | undefined): T | null {
  for (const decl of decls) {
    const value = get(decl);
    if (value !== null && value !== undefined) return value;
  }
  return null;
}

// -------------------------------------------------------------- visibility

type VisibilityOptions = Pick<ResolvedOptions, "namespaces" | "include">;

/** Decides which symbols are hidden, and by which rule: SPEC.md sections 3 and 5. In the order of the program. */
export function suppress(entities: ReadonlyMap<string, Entity>, { namespaces, include }: VisibilityOptions): Map<string, SuppressionRule> {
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
      if (include.internalNamespaces.includes(main.name)) return "internal-namespace";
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

  if (!include.undocumented) {
    // Children first: a class stays when something in it is documented, and an enum keeps all its enumerators.
    const keep = (entity: Entity): boolean => {
      if (rules.has(entity.id)) return false;
      const kept = entity.children.filter(keep);
      const { kind } = entity.main;
      if (kind === "namespace" || entity.isDocumented || kept.length > 0) return true;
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
  return rules;
}

export function listSuppressed(entities: ReadonlyMap<string, Entity>, rules: ReadonlyMap<string, SuppressionRule>): Suppressed[] {
  return [...entities.values()].flatMap(({ id, main }) => {
    const rule = rules.get(id);
    if (!rule) return [];
    const own = main.isAnonymous ? `${main.qualifiedName === "" ? "" : "::"}(${main.kind})` : (main.specializationArgs ?? "");
    return [{ id, qualifiedName: main.qualifiedName + own, kind: main.kind, rule }];
  });
}
