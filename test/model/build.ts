/** Short ways to write a model by hand, for tests of the components. */
import type {
  Block, DocParam, Documentation, Group, Inline, Model, NamedSection, NoteKind, Page, Placement, Symbol, SymbolRef, Unit,
} from "../../src/core/model.ts";
import type { SourceRange, Token } from "../../src/core/raw.ts";

export const place = (file: string, line: number): SourceRange => ({ file, start: 0, end: 0, line, column: 1, endLine: line });

/** Tokens: `{name|id}` is a linked symbol, `<<x>>` a parameter, and everything else text. */
export function cpp(source: string): Token[] {
  return source.split(/(\{[^{}|]+\|[^{}]+\}|<<\w+>>)/).filter((part) => part !== "").map((part): Token => {
    const symbol = /^\{([^{}|]+)\|([^{}]+)\}$/.exec(part);
    if (symbol?.[1] !== undefined && symbol[2] !== undefined) return { kind: "symbol", text: symbol[1], target: symbol[2] };
    const param = /^<<(\w+)>>$/.exec(part);
    return param?.[1] === undefined ? { kind: "text", text: part } : { kind: "param", text: param[1] };
  });
}

/** `model` finds the place, unless it is given. */
export const resolved = (query: string, target: string, place?: SymbolRef["place"]): SymbolRef =>
  ({ query, target, status: "resolved", ...(place ? { place } : {}) });
export const unresolved = (query: string): SymbolRef => ({ query, target: null, status: "unresolved" });

/** Running text: `` `code` ``, `` `name|id` `` for code with a link, and `$tex$`. */
export function text(source: string): Inline[] {
  return source.split(/(`[^`]+`|\$[^$]+\$)/).filter((part) => part !== "").map((part): Inline => {
    if (part.startsWith("$")) return { type: "math", tex: part.slice(1, -1) };
    if (!part.startsWith("`")) return { type: "text", text: part };
    const [name = "", target] = part.slice(1, -1).split("|");
    return { type: "code", text: name, ref: target === undefined ? null : resolved(name, target) };
  });
}

export const p = (source: string | Inline[]): Block => ({
  type: "paragraph",
  children: typeof source === "string" ? text(source) : source,
});
export const equation = (tex: string): Block => ({ type: "math", tex });
export const note = (kind: NoteKind, ...children: (string | Block)[]): Block => ({
  type: "note",
  kind,
  title: null,
  children: children.map((child) => (typeof child === "string" ? p(child) : child)),
});

/** `J/(mol K)`, `m^3/mol` or `-`. */
export function unit(source: string): Unit {
  const [above = "", below = ""] = source.split("/");
  const read = (list: string, sign: number) =>
    list.replace(/[()]/g, "").split(" ").filter((factor) => !["", "-", "1"].includes(factor)).map((factor) => {
      const [symbol = "", power = "1"] = factor.split("^");
      return { symbol, power: sign * Number(power) };
    });
  return { source, factors: [...read(above, 1), ...read(below, -1)] };
}

/** `["c", "Molar concentration.", "mol/m^3"]` */
export type ParamText = [names: string, description: string, unit?: string | undefined, direction?: DocParam["direction"]];

const param = ([names, description, symbols, direction = null]: ParamText, line: number): DocParam => ({
  names: names.split(", "),
  direction,
  description: [p(description)],
  unit: symbols === undefined ? null : unit(symbols),
  line,
});

export interface DocsText {
  brief: string | Inline[];
  body?: Block[];
  params?: ParamText[];
  tparams?: ParamText[];
  returns?: [description: string, unit?: string];
  retvals?: Documentation["retvals"];
  throws?: Documentation["throws"];
  unit?: string;
}

export const docs = (source: DocsText, range: SourceRange): Documentation => ({
  brief: typeof source.brief === "string" ? text(source.brief) : source.brief,
  body: source.body ?? [],
  params: (source.params ?? []).map((entry) => param(entry, range.line)),
  tparams: (source.tparams ?? []).map((entry) => param(entry, range.line)),
  returns: source.returns
    ? { description: [p(source.returns[0])], unit: source.returns[1] === undefined ? null : unit(source.returns[1]) }
    : null,
  retvals: source.retvals ?? [],
  throws: source.throws ?? [],
  unit: source.unit === undefined ? null : unit(source.unit),
  range,
});

type SymbolText = Partial<Omit<Symbol, "signature" | "docs" | "location">> &
  Pick<Symbol, "id" | "kind" | "name"> & { signature: string; docs?: DocsText; at: [file: string, line: number] };

export function symbol({ signature, docs: comment, at, ...rest }: SymbolText): Symbol {
  const location = place(...at);
  return {
    library: "main",
    specializationArgs: null,
    qualifiedName: rest.id.replace(/~.*$/, ""),
    parent: null,
    access: "public",
    templateParams: [],
    constraints: [],
    params: [],
    returnType: null,
    type: null,
    attributes: [],
    qualifiers: [],
    bases: [],
    requirements: [],
    specializationOf: null,
    include: null,
    groups: [],
    section: null,
    isFriend: false,
    isAnonymous: false,
    ...rest,
    signature: cpp(signature),
    docs: comment ? docs(comment, location) : null,
    location,
  };
}

export type PageText = Pick<Page, "kind" | "path" | "title"> & Partial<Page>;

export const page = (source: PageText): Page => ({
  key: source.path,
  symbol: null,
  group: null,
  namedSection: null,
  docs: null,
  sections: [],
  children: [],
  ...source,
});

/** An `@name` block, in a class or not. */
export const namedBlock = (id: string, title: string, brief?: string): NamedSection => ({
  id, title, parent: null, isFamily: false, location: place("a.hpp", 1), docs: brief === undefined ? null : docs({ brief }, place("a.hpp", 1)),
});

/** Puts everything together. Placements follow from the pages; `anchors` are those of single overloads and members. */
export function model(
  parts: { symbols: Symbol[]; pages: Page[]; groups?: Group[]; namedSections?: NamedSection[] },
  anchors: Record<string, Placement> = {},
): Model {
  const byKey = <T>(list: T[], key: (item: T) => string) => Object.fromEntries(list.map((item) => [key(item), item]));
  const symbols = byKey(parts.symbols, ({ id }) => id);
  const placements: Record<string, Placement> = {};
  for (const entry of parts.pages) {
    for (const { anchor, symbols: ids } of entry.sections) for (const id of ids) placements[id] = { page: entry.key, anchor, section: anchor };
    if (entry.symbol !== null) {
      placements[entry.symbol] = { page: entry.key, anchor: null, section: null };
      entry.docs ??= symbols[entry.symbol]?.docs ?? null;
    }
  }
  const all = { ...placements, ...anchors };
  setPlaces(parts, all);
  return {
    version: 1,
    files: {},
    symbols,
    groups: byKey(parts.groups ?? [], ({ id }) => id),
    namedSections: byKey(parts.namedSections ?? [], ({ id }) => id),
    pages: byKey(parts.pages, ({ key }) => key),
    placements: all,
    suppressed: [],
    problems: [],
  };
}

/** Gives the links made by `resolved` their place: for one of several overloads, the section of all. */
function setPlaces(value: unknown, placements: Record<string, Placement>): void {
  if (typeof value !== "object" || value === null) return;
  const ref = value as SymbolRef;
  const placement = ref.status === "resolved" && ref.target !== null ? placements[ref.target] : undefined;
  if (placement) ref.place ??= { page: placement.page, anchor: placement.section };
  for (const child of Object.values(value)) setPlaces(child, placements);
}
