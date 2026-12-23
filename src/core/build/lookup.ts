/**
 * Looks up names that are only text, as C++ would from a given place: SPEC.md section 7.1.
 *
 * The innermost scope that knows the first part of a name decides, also when what it finds there is hidden or not the
 * right thing. So a name never leads past a hidden symbol to another one with the same name further out.
 */
import type { Placement, SymbolRef } from "../model.ts";
import { type Entity, isCallable, isClass, isTag, squeeze, textOf } from "./entities.ts";
import { isInline, shownScope } from "./inline.ts";
import { push } from "./tree.ts";

/** One part of a name such as `a::Box<int>::get`. */
interface Part {
  name: string;
  /** With the brackets; empty if there are none. */
  args: string;
}

interface Query {
  isGlobal: boolean;
  parts: Part[];
  /** Types of the parameters; empty for `()`. Null without parentheses. */
  params: string[] | null;
  qualifiers: string[];
}

/** Where a name is written. */
export interface Place {
  /** Scopes from the inside out, each a class, enum or namespace, and null for the global scope. */
  scopes: readonly (Entity | null)[];
  /** Used one by one when the scopes don't know the name. All that know it must agree. */
  fallback: readonly Entity[];
  /** Names of parameters, which hide everything else. */
  params: ReadonlySet<string>;
}

export type Found =
  | { kind: "none" | "parameter" }
  | { kind: "symbols"; entities: Entity[] };

export type Resolution =
  | { kind: "none" | "parameter" }
  /** It exists, but isn't shown: also because it is outside of the namespaces, or a macro that no comment is about. */
  | { kind: "hidden" | "outside" | "macro" }
  | { kind: "ambiguous"; names: string[] }
  | { kind: "found"; target: Entity; place: NonNullable<SymbolRef["place"]> };

/** Splits at a separator that is not inside brackets. */
function splitOutside(text: string, separator: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < text.length; i++) {
    const char = text.charAt(i);
    if ("<([".includes(char)) depth++;
    else if (">)]".includes(char)) depth--;
    else if (depth === 0 && text.startsWith(separator, i)) {
      parts.push(text.slice(from, i));
      from = i + separator.length;
      i = from - 1;
    }
  }
  return [...parts, text.slice(from)];
}

export function parseQuery(text: string): Query | null {
  let rest = text.trim();
  const isGlobal = rest.startsWith("::");
  if (isGlobal) rest = rest.slice(2);
  // The brackets of an operator's own name are not like others.
  const [, before = "", operator] = /^((?:.*::)?)\s*(operator\s*(?:\(\s*\)|\[\s*\]|""\s*\w+|[^\s\w()[\]"]+|\s[^(]+))/s.exec(rest) ?? [];
  let tail: string;
  if (operator !== undefined) tail = rest.slice(rest.indexOf(operator, before.length) + operator.length);
  else {
    const open = splitOutside(rest.replace(/\(/, "\u0000("), "\u0000")[0]?.length as number;
    tail = rest.slice(open);
    rest = rest.slice(0, open);
  }
  const [, inside, words] = /^\s*(?:\((.*)\))?\s*((?:const|volatile|noexcept|&&?|\s)*)$/s.exec(tail) ?? [];
  if (words === undefined) return null;
  const scopes = splitOutside(operator === undefined ? rest : before.replace(/::$/, ""), "::");
  const parts = (operator !== undefined && before === "" ? [] : scopes).map((part) => {
    const [, name = "", args = ""] = /^\s*(~?\s*[\p{L}\p{N}_]+)\s*(<.*>)?\s*$/su.exec(part) ?? [];
    return { name: name.replace(/\s/g, ""), args: squeeze(args) };
  });
  if (operator !== undefined) parts.push({ name: squeeze(operator), args: "" });
  if (parts.some(({ name }) => name === "")) return null;
  const params = inside === undefined ? null : splitOutside(inside, ",").map(normaliseType).filter((type) => type !== "");
  return { isGlobal, parts, params, qualifiers: words.match(/const|volatile|&&?/g) ?? [] };
}

/** `const int` and `int` are the same type for a parameter. */
const normaliseType = (type: string): string => squeeze(type).replace(/^const (?!.*[*&])/, "").replace(/ ?\bconst$/, "");

/** What a finished list of symbols and places can tell about names. */
export class Lookup {
  readonly #entities: ReadonlyMap<string, Entity>;
  readonly #placements: ReadonlyMap<string, Placement>;
  /** Those in the global scope. */
  readonly #top: Entity[];
  /** What is in each scope, by name. Made when it is first needed. */
  readonly #names = new Map<Entity | null, Map<string, Entity[]>>();

  constructor(entities: ReadonlyMap<string, Entity>, placements: ReadonlyMap<string, Placement>) {
    this.#entities = entities;
    this.#placements = placements;
    this.#top = [...entities.values()].filter(({ main }) => !entities.has(main.parent ?? ""));
  }

  /** The scopes around something, itself included when it is one. */
  scopesOf(entity: Entity | null): (Entity | null)[] {
    if (!entity) return [null];
    const outer = this.scopesOf(this.#entities.get(entity.main.parent ?? "") ?? null);
    return isScope(entity) ? [entity, ...outer] : outer;
  }

  /** A single place to link to, if there is exactly one. */
  resolve(text: string, place: Place): Resolution {
    const found = this.find(text, place);
    if (found.kind !== "symbols") return found;
    // `fmt::v12` is shown as `fmt`.
    const shown = new Set(found.entities.map((entity) => shownScope(entity) ?? entity));
    const visible = [...shown].filter(({ id }) => this.#placements.has(id));
    const [target] = visible;
    if (!target) {
      if (!found.entities.every(({ rule }) => rule === "outside-namespaces")) return { kind: "hidden" };
      return { kind: found.entities.every(({ main }) => main.kind === "macro") ? "macro" : "outside" };
    }
    const placementOf = ({ id }: Entity): Placement => this.#placements.get(id) as Placement;
    const { page, anchor, section } = placementOf(target);
    const isShared = visible.every((other) => placementOf(other).page === page && placementOf(other).section === section);
    if (visible.length === 1 || isShared) return { kind: "found", target, place: { page, anchor: visible.length === 1 ? anchor : section } };
    return { kind: "ambiguous", names: [...new Set(visible.map(({ main }) => main.qualifiedName + (main.specializationArgs ?? "")))] };
  }

  /** All symbols that a name can mean, hidden ones included. */
  find(text: string, { scopes, fallback, params }: Place): Found {
    const query = parseQuery(text);
    if (!query) return { kind: "none" };
    const [first] = query.parts as [Part];
    if (!query.isGlobal && params.has(first.name)) return { kind: "parameter" };
    if (query.isGlobal) return symbols(this.#inScope(null, query) ?? []);
    for (const scope of scopes) {
      const found = this.#inScope(scope, query);
      if (found) return symbols(found);
    }
    const others = new Set(fallback.flatMap((scope) => this.#inScope(scope, query) ?? []));
    return symbols([...others]);
  }

  /**
   * The members with this name that a base class such as `Box<T>` has, those that it inherits included. Only Clang could
   * tell which specialisation that is, so there are none if it makes a difference.
   */
  membersOf(scope: Entity, name: string): Entity[] {
    const found = this.versionsOf(scope, true).map((one) => this.#members(one, squeeze(name))).filter((members) => members.length > 0);
    const [first = [], ...others] = found;
    return others.every((members) => members.length === first.length && members.every((one) => first.includes(one))) ? first : [];
  }

  /** The class, or nothing when it is a template with specialisations. With `all`, these too. */
  versionsOf(scope: Entity, all = false): Entity[] {
    const versions = this.#siblings(scope).filter(({ main }) => isClass(main.kind));
    return all || versions.length === 1 ? versions : [];
  }

  /** Null when this scope doesn't know the first part. */
  #inScope(scope: Entity | null, { parts, params, qualifiers }: Query): Entity[] | null {
    let current = [scope];
    let result: Entity[] = [];
    for (const [i, part] of parts.entries()) {
      const isLast = i === parts.length - 1;
      let found = current.flatMap((one) => this.#members(one, part.name));
      // Inside a class, its name means the class. `Box::Box` and `Box(int)` are its constructors.
      if (!isLast || (i === 0 && !params)) {
        found = found.map((one) => (one.main.kind === "constructor" ? (this.#entities.get(one.main.parent as string) as Entity) : one));
      }
      // `Box<T>` in a specialisation of `Box` is not the class around it, as `Box` is.
      if (part.args !== "") found = found.flatMap((one) => (one.main.specializationArgs === null || !isClass(one.main.kind) ? [one] : this.#siblings(one)));
      found = pick([...new Set(found)], part.args);
      if (i === 0 && found.length === 0) return null;
      result = found;
      current = found.filter(isScope);
    }
    return matching(result, params, qualifiers);
  }

  /** Members with this name, in the class itself or else in its base classes. The name of a class is a member of it. */
  #members(scope: Entity | null, name: string, seen = new Set<Entity>()): Entity[] {
    if (scope) seen.add(scope);
    const own = this.#namesIn(scope).get(name) ?? [];
    if (own.length > 0 || !scope) return own;
    if (isClass(scope.main.kind) && scope.main.name === name) return [scope];
    return scope.main.bases.flatMap(({ target }) => {
      const base = this.#entities.get(target ?? "");
      return base && !seen.has(base) ? this.#members(base, name, seen) : [];
    });
  }

  /** A template and all its specialisations, by one of these. */
  #siblings({ main: { name, parent } }: Entity): readonly Entity[] {
    return this.#namesIn(this.#entities.get(parent ?? "") ?? null).get(name) as Entity[];
  }

  #namesIn(scope: Entity | null): ReadonlyMap<string, Entity[]> {
    const known = this.#names.get(scope);
    if (known) return known;
    const names = new Map<string, Entity[]>();
    for (const entity of this.#direct(scope)) push(names, squeeze(entity.main.name), entity);
    this.#names.set(scope, names);
    return names;
  }

  /** What is in a scope, also through anonymous classes, unscoped enums and inline namespaces. */
  #direct(scope: Entity | null): Entity[] {
    const all = scope ? scope.children : this.#top;
    // In `struct { int x; } point;`, only `point.x` means something.
    const isType = ({ main: { kind, isAnonymous, range } }: Entity): boolean => isAnonymous && isClass(kind) && all.some(({ main }) =>
      !main.isAnonymous && main.range.file === range.file && main.range.start <= range.start && range.end <= main.range.end);
    return all.flatMap((child) => (isTransparent(child) && !isType(child) ? [child, ...this.#direct(child)] : [child]));
  }
}

const symbols = (entities: Entity[]): Found => (entities.length === 0 ? { kind: "none" } : { kind: "symbols", entities });

const isScope = ({ main: { kind } }: Entity): boolean => isClass(kind) || kind === "namespace" || kind === "enum";

function isTransparent({ main }: Entity): boolean {
  const { kind, isAnonymous, signature } = main;
  if (kind === "enum") return !/\benum (?:class|struct)\b/.test(textOf(signature));
  return isAnonymous || isInline(main);
}

/** Of a template and its specialisations, the one with these arguments. Any other arguments mean the template. */
function pick(found: readonly Entity[], args: string): Entity[] {
  const special = args === "" ? [] : found.filter(({ main }) => squeeze(main.specializationArgs ?? "") === args);
  if (special.length > 0) return special;
  const primary = found.filter(({ main }) => main.specializationArgs === null && main.specializationOf === null);
  const rest = primary.length > 0 ? primary : [...found];
  // `Box` means the class, not its deduction guides, nor the alias in `typedef struct { ... } Box;`.
  const classes = rest.filter(({ main }) => isTag(main.kind));
  const names = new Set(classes.map(({ main }) => main.qualifiedName));
  return rest.filter(({ main }) => !["deduction-guide", "type-alias"].includes(main.kind) || !names.has(main.qualifiedName));
}

function matching(found: readonly Entity[], params: string[] | null, qualifiers: readonly string[]): Entity[] {
  if (!params) return [...found];
  const callable = found.filter(({ main }) => isCallable(main.kind));
  // `size()` is how people write the name of a function, whatever its parameters are. `size(void)` has none.
  const wanted = params.length === 1 && params[0] === "void" ? [] : params;
  const same = params.length === 0 ? callable : callable.filter(({ main }) => {
    const types = main.params.map(({ type }) => normaliseType(textOf(type)));
    return types.length === wanted.length && types.every((type, i) => type === wanted[i]);
  });
  if (qualifiers.length === 0) return same;
  return same.filter(({ main }) => main.qualifiers.length === qualifiers.length && qualifiers.every((word) => main.qualifiers.includes(word)));
}
