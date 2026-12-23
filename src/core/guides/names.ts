/**
 * Looks up C++ names in hand-written pages: SPEC.md sections 7.1 and 8.
 *
 * It needs nothing but the finished model, so it can start again whenever that changes, and wherever the model has
 * gone to as JSON. The rules are those for comments, because the same `Lookup` applies them.
 */
import { type Entity, textOf } from "../build/entities.ts";
import { namespaceNames, namespacesCalled } from "../build/inline.ts";
import { Lookup, parseQuery, type Place, type Resolution } from "../build/lookup.ts";
import { byName, describeMiss, suggestName } from "../build/misses.ts";
import { push } from "../build/tree.ts";
import type { Model, Page, Suppressed, Symbol, SymbolRef } from "../model.ts";
import type { RawDecl, SourceRange } from "../raw.ts";

export interface Miss {
  kind: "missing";
  message: string;
  suggestion: string;
}
export type NamedPlace = { kind: "found"; place: NonNullable<SymbolRef["place"]> } | Miss;
/** Ids in the order of the page, where documented overloads come first. */
export type NamedSymbols = { kind: "found"; ids: string[] } | Miss;

type Failed = Exclude<Resolution, { kind: "found" }>;

export class Names {
  readonly #model: Model;
  readonly #lookup: Lookup;
  readonly #entities: ReadonlyMap<string, Entity>;
  /** What pages show. */
  readonly #byName: ReadonlyMap<string, readonly Entity[]>;
  /** A guide is in no namespace, like the comment about a file. */
  readonly #anywhere: Place;
  /** For guesses, only full names count. */
  readonly #full: Place;

  readonly #isStrict: boolean;

  /**
   * @param namespaces The option with that name: names can also be written as inside one of these.
   * @param isStrict For a model that doesn't say what it has left out: only full names are found, as a shorter one
   *   could mean something hidden.
   */
  constructor(model: Model, namespaces: readonly string[], isStrict = false) {
    this.#isStrict = isStrict;
    const entities = entitiesOf(model);
    this.#model = model;
    this.#entities = entities;
    this.#lookup = new Lookup(entities, new Map(Object.entries(model.placements)));
    const visible = Object.keys(model.symbols).map((id) => entities.get(id) as Entity);
    this.#byName = byName(visible);
    this.#full = { scopes: [null], fallback: [], params: new Set() };
    const names = namespaceNames([...entities.values()].flatMap(({ decls }) => decls));
    const listed = new Set(namespaces.flatMap((name) => namespacesCalled(name, names)));
    this.#anywhere = { ...this.#full, fallback: visible.filter(({ main, decls: [first] }) => main.kind === "namespace" && listed.has(first?.qualifiedName as string)) };
  }

  /** Where a link leads that its author has written as one. */
  link(name: string): NamedPlace {
    const resolution = this.#lookup.resolve(name, this.#anywhere);
    if (resolution.kind !== "found") return this.#miss(name, resolution);
    if (!this.#isStrict || this.#isFull(name, resolution.target)) return resolution;
    return { kind: "missing", message: `${name} is not a full name, and a page that a server makes can only link to those`, suggestion: `Write ${this.#fullNames(resolution.target)[0]}` };
  }

  /**
   * For inline code, which can be anything. Null unless it is the full name of something, or clearly meant to be:
   * then its beginning is a visible namespace or class. A single word counts only when it is a macro.
   */
  guess(code: string): NamedPlace | null {
    const query = parseQuery(code) ?? parseQuery(code.replace(/\(.*\)$/s, ""));
    if (!query) return null;
    const [{ name: word, args: brackets }] = query.parts as [{ name: string; args: string }];
    if (query.parts.length < 2 && !query.isGlobal) {
      const macro = brackets === "" ? this.#lookup.resolve(word, this.#full) : null;
      return macro?.kind === "found" && macro.target.main.kind === "macro" ? macro : null;
    }
    const exact = this.#lookup.resolve(code, this.#full);
    if (exact.kind === "found") return this.#isStrict && !this.#isFull(code, exact.target) ? null : exact;
    if (exact.kind === "ambiguous") return this.#unclear(code, exact);
    // In a call such as `f::area(x, y)`, the arguments are no types.
    const parts = query.parts.map(({ name, args }) => name + args);
    for (let count = parts.length; count > 0; count--) {
      const known = this.#lookup.resolve(parts.slice(0, count).join("::"), this.#full);
      if (known.kind === "none") continue;
      if (this.#isStrict) return null;
      if (known.kind === "found" && count === parts.length) return known;
      if (known.kind === "found" && !this.#isWhole(known.target)) return null;
      // What is hidden exists, so nobody has made a mistake.
      return ["hidden", "outside", "macro"].includes(known.kind) ? null : this.#unclear(code, exact);
    }
    return null;
  }

  /**
   * What an embedded name stands for: one symbol, or all overloads with that name.
   * @param overload Only this one of them, counted from 1.
   */
  symbols(name: string, overload: number | null = null): NamedSymbols {
    const place = this.link(name);
    if (place.kind === "missing") return place;
    const found = this.#lookup.find(name, this.#anywhere) as { entities: Entity[] };
    const ids = new Set(found.entities.map(({ id }) => id));
    const { symbol, sections } = this.#model.pages[place.place.page] as Page;
    const ordered = [symbol, ...sections.flatMap(({ symbols }) => symbols)].filter((id) => id !== null).filter((id) => ids.has(id));
    if (overload === null) return { kind: "found", ids: ordered };
    const chosen = ordered[overload - 1];
    if (chosen !== undefined) return { kind: "found", ids: [chosen] };
    return { kind: "missing", message: `${name} has no overload ${overload}`, suggestion: ordered.length > 1 ? `Choose one from 1 to ${ordered.length}` : "Leave the number out" };
  }

  /**
   * The name that the site shows, and the one with all inline namespaces. Both have the arguments of the specialisation
   * that it is in, which qualified names don't have.
   */
  #fullNames({ id }: Entity): [string, string] {
    const nameOf = (symbol: Symbol, isShort: boolean): string => {
      const { name, qualifiedName, specializationArgs, parent, inlineNamespace } = symbol;
      const around = this.#model.symbols[parent ?? ""];
      const inline = isShort || inlineNamespace === undefined ? undefined : this.#entities.get(inlineNamespace)?.main.qualifiedName;
      const scope = inline ?? (around && nameOf(around, isShort));
      return `${scope === undefined ? qualifiedName : `${scope}::${name}`}${specializationArgs ?? ""}`;
    };
    const target = this.#model.symbols[id] as Symbol;
    return [nameOf(target, true), nameOf(target, false)];
  }

  #isFull(written: string, target: Entity): boolean {
    const name = parseQuery(written)?.parts.map((part) => part.name + part.args).join("::");
    return name !== undefined && this.#fullNames(target).some((one) => unspaced(one) === unspaced(name));
  }

  /** Whether the model has everything that can be named inside of this. */
  #isWhole({ main: { kind, bases } }: Entity, seen = new Set<string>()): boolean {
    // An alias can stand for a class of another library.
    if (!["namespace", "class", "struct", "union", "enum"].includes(kind)) return false;
    return bases.every(({ target }) => {
      if (target === null || seen.has(target)) return target !== null;
      seen.add(target);
      // Of a hidden one, only its own members are known.
      return target in this.#model.symbols && this.#isWhole(this.#entities.get(target) as Entity, seen);
    });
  }

  /** Someone who writes about what is gone, or is still to come, can say so. */
  #unclear(code: string, resolution: Failed): Miss {
    return this.#miss(code, resolution, `write <code>${code}</code> if it is right`, this.#full);
  }

  #miss(name: string, resolution: Failed, otherwise = "write it without a link", place = this.#anywhere): Miss {
    const resolve = (other: string): Resolution => this.#lookup.resolve(other, place);
    const parts = parseQuery(name)?.params ? this.#overloads(name).filter((other) => resolve(other).kind === "found") : [];
    const suggestion = parts.length > 0 ? `Write one of these: ${parts.join(", ")}` : suggestName(name, resolution, this.#byName, resolve, otherwise);
    return { kind: "missing", message: describeMiss(name, resolution), suggestion };
  }

  /** The functions with this name, whatever their parameters are. */
  #overloads(name: string): string[] {
    const found = this.#lookup.find(name.slice(0, name.lastIndexOf("(")), this.#anywhere);
    const entities = found.kind === "symbols" ? found.entities.filter(({ id }) => id in this.#model.symbols) : [];
    return entities.map(({ main: { qualifiedName, params, qualifiers } }) =>
      [`${qualifiedName}(${params.map(({ type }) => textOf(type)).join(", ")})`, ...qualifiers].join(" "));
  }
}

const unspaced = (name: string): string => name.replace(/\s/g, "");

const NOWHERE: SourceRange = { file: "", start: 0, end: 0, line: 0, column: 0, endLine: 0 };

/** What `Lookup` reads of the symbols. The rest is left empty: it was used up when the model was made. */
function entitiesOf({ symbols, suppressed, inlineNamespaces = [] }: Model): Map<string, Entity> {
  const entities = new Map<string, Entity>();
  const leftOut = inlineNamespaces.map((one) => ({ ...one, kind: "namespace" as const, isInline: true }));
  const others = [...suppressed, ...leftOut];
  const fullName = fullNames(symbols, others);
  for (const symbol of Object.values(symbols)) entities.set(symbol.id, entityOf(symbol.id, { ...hiddenDecl(symbol), ...shownDecl(symbol) }, fullName(symbol)));
  // The model has only the names of hidden symbols, but those say what they are in.
  const scopes = new Map<string, string[]>();
  for (const { id, qualifiedName, kind } of [...Object.values(symbols).map((symbol) => ({ ...symbol, qualifiedName: fullName(symbol) })), ...others]) {
    if (["namespace", "class", "struct", "union", "enum"].includes(kind)) push(scopes, qualifiedName, id);
  }
  for (const one of others) {
    const parts = parseQuery(one.qualifiedName)?.parts;
    const own = parts?.at(-1);
    // Something anonymous can't be named.
    if (!parts || !own) continue;
    const parent = scopes.get(parts.slice(0, -1).map(({ name, args }) => name + args).join("::"))?.[0] ?? null;
    const isLeftOut = leftOut.some(({ id }) => id === one.id);
    const decl = { ...hiddenDecl(one), name: own.name, specializationArgs: own.args || null, parent, attributes: one.isInline ? ["inline"] : [] };
    entities.set(one.id, { ...entityOf(one.id, decl, one.qualifiedName), isLeftOut, rule: "rule" in one ? one.rule : null });
  }
  for (const entity of entities.values()) {
    entity.scope = entities.get(entity.main.parent ?? "") ?? null;
    entity.scope?.children.push(entity);
  }
  return entities;
}

/** Gives the names back the inline namespaces that `Symbol` leaves out. */
function fullNames(symbols: Model["symbols"], others: readonly Pick<Suppressed, "id" | "qualifiedName">[]): (symbol: Symbol) => string {
  const names = new Map(others.map(({ id, qualifiedName }) => [id, qualifiedName]));
  const nameOf = (symbol: Symbol): string => {
    const known = names.get(symbol.id);
    if (known !== undefined) return known;
    const parent = realParent(symbol) ?? "";
    const scope = symbols[parent] ? nameOf(symbols[parent]) : names.get(parent);
    // An unknown scope is one that is not in the headers.
    const name = scope === undefined ? symbol.qualifiedName : [scope, symbol.name].filter(Boolean).join("::");
    names.set(symbol.id, name);
    return name;
  };
  return nameOf;
}

const realParent = ({ parent, inlineNamespace }: Symbol): string | null => inlineNamespace ?? parent;

const shownDecl = (symbol: Symbol): Partial<RawDecl> => {
  const { location, docs: _docs, requirements: _requirements, ...decl } = symbol;
  return { ...decl, parent: realParent(symbol), range: location };
};

const hiddenDecl = ({ id, qualifiedName, kind }: Pick<Suppressed, "id" | "qualifiedName" | "kind">): RawDecl => ({
  id, qualifiedName, kind, name: "", specializationArgs: null, parent: null, access: "public", range: NOWHERE, nameRange: NOWHERE,
  isDefinition: true, signature: [], templateParams: [], constraints: [], params: [], returnType: null, type: null, attributes: [],
  qualifiers: [], bases: [], requirements: [], specializationOf: null, isFriend: false, isAnonymous: false,
});

const entityOf = (id: string, main: RawDecl, fullName: string): Entity => ({
  id, main, included: main, decls: [{ ...main, qualifiedName: fullName }], parts: [], isDocumented: false, isInternal: false, location: main.range, groups: [], friendOf: [], section: null,
  children: [], scope: null, isLeftOut: false, rule: null, params: new Set(), tparams: new Set(), names: { params: new Map(), tparams: new Map() },
});
