/** Decides what is on a page and in which order. The contents list uses the same data, so that both agree. */
import type { Block, Documentation, Model, NamedSection, Page, PageSection, Symbol } from "../core/model.ts";
import type { SymbolKind, Token } from "../core/raw.ts";

export interface Heading {
  depth: number;
  slug: string;
  text: string;
}

/** A part of a page. Without a title, its sections are directly below the page's title. */
export interface PageGroup {
  id: string;
  title: string | null;
  named: NamedSection | null;
  collapsed: boolean;
  /** Pages of nested classes. */
  pages: Page[];
  /** Shown as rows of one table. */
  members: Symbol[];
  /** Shown as bounded boxes. */
  sections: PageSection[];
}

const ROWS: SymbolKind[] = ["field", "variable", "enumerator", "type-alias"];
const TYPES: SymbolKind[] = ["class", "struct", "union", "enum", "type-alias", "concept"];

function symbolOf(model: Model, id: string): Symbol {
  const symbol = model.symbols[id];
  if (!symbol) throw new Error(`The model has no symbol ${id}, but a page shows it`);
  return symbol;
}

/** What is inside a class or enum that is shown on another symbol's page. */
export function membersOf(model: Model, symbol: Symbol): Symbol[] {
  const page = model.placements[symbol.id]?.page;
  return Object.values(model.symbols).filter(
    (member) => member.parent === symbol.id && page !== undefined && model.placements[member.id]?.page === page,
  );
}

const PARTS = [
  { id: "member-types", title: "Types", has: (kind: SymbolKind) => TYPES.includes(kind) },
  { id: "data-members", title: "Data members", has: (kind: SymbolKind) => kind === "field" || kind === "variable" },
  { id: "special-members", title: "Constructors", has: (kind: SymbolKind) => kind === "constructor" || kind === "destructor" },
  { id: "member-functions", title: "Member functions", has: (kind: SymbolKind) => kind === "method" || kind === "conversion" },
  // Friends, deduction guides, macros and anything that comes later.
  { id: "related", title: "Related", has: () => true },
];

const slug = (title: string) => title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "");

/** The groups of a page, without empty ones. */
export function outline(model: Model, page: Page): PageGroup[] {
  const shown = new Set(page.sections.flatMap((section) => section.symbols));
  const sections = page.sections.filter(({ symbols }) => {
    if (symbols.includes(page.symbol ?? "")) return false;
    // Members of a class or enum that has a box on this page are inside that box.
    return !symbols.every((id) => {
      const { parent } = symbolOf(model, id);
      return parent !== null && parent !== page.symbol && shown.has(parent);
    });
  });
  const group = (id: string, title: string | null, list: PageSection[], extra: Partial<PageGroup> = {}): PageGroup => {
    const isRow = (section: PageSection) =>
      page.kind === "class" && section.symbols.every((symbol) => ROWS.includes(symbolOf(model, symbol).kind));
    return {
      id,
      title,
      named: null,
      collapsed: false,
      pages: [],
      members: list.filter(isRow).flatMap(({ symbols }) => symbols.map((symbol) => symbolOf(model, symbol))),
      sections: list.filter((section) => !isRow(section)),
      ...extra,
    };
  };
  const filled = (groups: PageGroup[]) =>
    groups.filter(({ pages, members, sections }) => pages.length + members.length + sections.length > 0);

  if (page.kind !== "class") {
    const isIndex = page.kind === "topic" || page.kind === "namespace";
    return filled([group("defined-here", isIndex ? "Defined here" : null, sections)]);
  }

  // Overloads share a box, also when their access differs. It belongs where the most visible one does.
  const accessOf = ({ symbols }: PageSection) => {
    const all = symbols.map((symbol) => symbolOf(model, symbol).access);
    return all.includes("public") ? "public" : all.includes("protected") ? "protected" : "private";
  };
  const namedOf = ({ symbols }: PageSection) => {
    const section = symbols.map((symbol) => symbolOf(model, symbol).section).find((id) => id !== null);
    return section === undefined ? null : (model.namedSections[section] ?? null);
  };
  const visible = sections.filter((section) => accessOf(section) === "public");
  const nestedPages = Object.values(model.pages).filter(
    (other) => other.symbol !== null && other !== page && model.symbols[other.symbol]?.parent === page.symbol,
  );

  const hasDestructor = visible.some(({ symbols }) => symbols.some((id) => symbolOf(model, id).kind === "destructor"));
  const parts = new Map<string, PageSection[]>(PARTS.map(({ id }) => [id, []]));
  const named = new Map<NamedSection, PageSection[]>();
  for (const section of visible) {
    const block = namedOf(section);
    const kind = symbolOf(model, section.symbols[0] ?? "").kind;
    if (block) named.set(block, [...(named.get(block) ?? []), section]);
    else parts.get(PARTS.find((part) => part.has(kind))?.id ?? "")?.push(section);
  }
  return filled([
    ...PARTS.map(({ id, title }) =>
      group(id, id === "special-members" && hasDestructor ? "Constructors and destructor" : title, parts.get(id) ?? [], id === "member-types" ? { pages: nestedPages } : {}),
    ),
    ...[...named].map(([block, list]) => group(`named-${slug(block.title)}`, block.title, list, { named: block })),
    ...(["protected", "private"] as const).map((access) =>
      group(
        `${access}-members`,
        access === "protected" ? "Protected members" : "Private members",
        sections.filter((section) => accessOf(section) === access),
        { collapsed: true },
      ),
    ),
  ]);
}

// ---------------------------------------------------------------- relations

const mentions = (id: string, tokens: Token[]) => tokens.some((token) => token.kind === "symbol" && token.target === id);

/** The symbols that a concept constrains, and the concepts that build on it. */
export function constrainedBy(model: Model, id: string): Symbol[] {
  return Object.values(model.symbols).filter((symbol) => {
    if (symbol.id === id) return false;
    if (symbol.kind === "concept") return mentions(id, symbol.signature);
    return [...symbol.templateParams.map(({ introducer }) => introducer), ...symbol.constraints].some((tokens) =>
      mentions(id, tokens),
    );
  });
}

/** A concept's requirements, if any has a comment. Without comments, the definition shows them well enough. */
export const documentedRequirements = ({ requirements }: Symbol) =>
  requirements.some(({ docs }) => docs !== null) ? requirements : [];

export function specializationsOf(model: Model, id: string): Symbol[] {
  return Object.values(model.symbols).filter(({ specializationOf }) => specializationOf === id);
}

export function derivedFrom(model: Model, id: string): Symbol[] {
  return Object.values(model.symbols).filter(({ bases }) => bases.some(({ target }) => target === id));
}

/** Pages under the heading that their kind has in an index. */
export function indexOf(model: Model, page: Page): { id: string; title: string; pages: Page[] }[] {
  const children = page.children.map((key) => {
    const child = model.pages[key];
    if (!child) throw new Error(`The model has no page ${key}, but ${page.key} lists it`);
    return child;
  });
  const titles: [Page["kind"][], string][] = [
    [["topic"], "Topics"],
    [["namespace"], "Namespaces"],
    [["concept"], "Concepts"],
    [["class"], "Classes"],
    [["family", "function"], "Functions"],
  ];
  return titles
    .map(([kinds, title]) => ({ id: `index-${slug(title)}`, title, pages: children.filter(({ kind }) => kinds.includes(kind)) }))
    .filter(({ pages }) => pages.length > 0);
}

// ---------------------------------------------------------------- documentation

type Note = Extract<Block, { type: "note" }>;
type Condition = Note & { kind: "pre" | "post" | "invariant" };

/** Separates what belongs in the reference table, and what a reader must see first, from the running text. */
export function arrange(docs: Documentation): { first: Note[]; text: Block[]; conditions: Condition[] } {
  const isCondition = (block: Block): block is Condition =>
    block.type === "note" && ["pre", "post", "invariant"].includes(block.kind);
  const isFirst = (block: Block): block is Note => block.type === "note" && block.kind === "deprecated";
  return {
    first: docs.body.filter(isFirst),
    text: docs.body.filter((block) => !isCondition(block) && !isFirst(block)),
    conditions: docs.body.filter(isCondition),
  };
}

// ---------------------------------------------------------------- contents list

/** The headings of a page with their levels, as Starlight's contents list wants them. */
export function headings(model: Model, page: Page): Heading[] {
  const list: Heading[] = [];
  const add = (depth: number, id: string, text: string) => list.push({ depth, slug: id, text });
  if (page.kind === "concept" && page.symbol !== null) {
    if (documentedRequirements(symbolOf(model, page.symbol)).length > 0) add(2, "requirements", "Requirements");
    if (constrainedBy(model, page.symbol).length > 0) add(2, "constrained-by", "Used by");
  }
  if (page.kind === "topic" || page.kind === "namespace") {
    for (const { id, title } of indexOf(model, page)) add(2, id, title);
  }
  for (const group of outline(model, page)) {
    if (group.title !== null) add(2, group.id, group.title);
    for (const { anchor, title } of group.sections) add(group.title === null ? 2 : 3, anchor, title);
  }
  if (page.kind === "class" && page.symbol !== null) {
    if (specializationsOf(model, page.symbol).length > 0) add(2, "specializations", "Specializations");
    if (derivedFrom(model, page.symbol).length > 0) add(2, "derived", "Derived classes");
  }
  return list;
}

/** Splits a name where it may break: after `_` and `::`, before `<`, and in the middle of `CamelCase`. */
export const splitName = (name: string): string[] => name.split(/(?<=_|::|,)|(?=<)|(?<=[a-z\d])(?=[A-Z])/);
