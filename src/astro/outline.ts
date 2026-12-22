/** Decides what is on a page and in which order. The contents list uses the same data, so that both agree. */
import type { Block, Documentation, Model, NamedSection, Page, PageSection, Symbol } from "../core/model.ts";
import type { Access, SymbolKind, Token } from "../core/raw.ts";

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
  /** Protected and private members are collapsed. */
  access: Access;
  /** Pages of nested classes. */
  pages: Page[];
  /** Shown as rows of one table. */
  rows: PageSection[];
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

/** Enums, and unions and classes without a name, have no page. Their small members are in their box. */
const isContainer = ({ kind, isAnonymous }: Symbol) => kind === "enum" || isAnonymous;

/** What is shown inside the box of a symbol, as rows of a table. */
export function membersOf(model: Model, symbol: Symbol): Symbol[] {
  const page = model.placements[symbol.id]?.page;
  if (page === undefined || !isContainer(symbol)) return [];
  return Object.values(model.symbols).filter(
    (member) => member.parent === symbol.id && ROWS.includes(member.kind) && model.placements[member.id]?.page === page,
  );
}

/** The symbols that a section is about: an enum, without its enumerators. */
export function subjectsOf(model: Model, { symbols }: PageSection): Symbol[] {
  const all = symbols.map((id) => symbolOf(model, id));
  return all.filter((symbol) => !all.some((other) => other.id === symbol.parent && membersOf(model, other).includes(symbol)));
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

/** Id of a heading that is not a symbol. No anchor of a symbol contains two hyphens in a row. */
export const partId = (name: string) => `part--${name}`;

const ACCESS = [
  { access: "public", title: "" },
  { access: "protected", title: "Protected members" },
  { access: "private", title: "Private members" },
] as const;

/** The groups of a page, without empty ones. */
export function outline(model: Model, page: Page): PageGroup[] {
  const shown = new Set(page.sections.flatMap((section) => section.symbols));
  const sections = page.sections.filter((section) => {
    const subjects = subjectsOf(model, section);
    if (subjects.some(({ id }) => id === page.symbol)) return false;
    // What is in the box of an enum on this page needs no place of its own.
    return !subjects.every((symbol) => {
      const parent = symbol.parent !== null && shown.has(symbol.parent) ? symbolOf(model, symbol.parent) : null;
      return parent !== null && membersOf(model, parent).includes(symbol);
    });
  });
  const ids = new Set<string>();
  const group = (name: string, title: string | null, list: PageSection[], extra: Partial<PageGroup> = {}): PageGroup => {
    let id = partId(name);
    for (let count = 2; ids.has(id); count++) id = partId(`${name}--${count}`);
    ids.add(id);
    const isRow = (section: PageSection) =>
      page.kind === "class" && subjectsOf(model, section).every(({ kind }) => ROWS.includes(kind));
    return {
      id,
      title,
      named: null,
      access: "public",
      pages: [],
      rows: list.filter(isRow),
      sections: list.filter((section) => !isRow(section)),
      ...extra,
    };
  };
  const filled = (groups: PageGroup[]) =>
    groups.filter(({ pages, rows, sections, named }) => pages.length + rows.length + sections.length > 0 || named?.docs);

  // Overloads can be in different `@name` blocks. They stay together, in the first one.
  const blocksOf = (section: PageSection) =>
    subjectsOf(model, section).map(({ section: id }) => (id === null ? undefined : model.namedSections[id])).filter((block) => block !== undefined);

  if (page.kind !== "class") {
    const isIndex = page.kind === "topic" || page.kind === "namespace";
    if (!isIndex) return filled([group("defined-here", null, sections)]);
    // A block of only variables, for example, is not a family. Of those with classes, only the description is missing.
    const elsewhere = Object.values(model.symbols).flatMap((symbol) => {
      const block = blockOf(model, symbol);
      const own = model.pages[model.placements[symbol.id]?.page ?? ""];
      return block && !block.isFamily && own && own !== page && blockPageOf(model, symbol) === page ? [{ block, own }] : [];
    });
    const blocks = [...new Set([...sections.flatMap(blocksOf), ...elsewhere.map(({ block }) => block)])];
    const pagesIn = (block: NamedSection) => [...new Set(elsewhere.filter((one) => one.block === block).map(({ own }) => own))];
    return filled([
      group("defined-here", "Defined here", sections.filter((section) => blocksOf(section).length === 0)),
      ...blocks.map((block) => group(`named-${slug(block.title)}`, block.title, sections.filter((section) => blocksOf(section)[0] === block), { named: block, pages: pagesIn(block) })),
    ]);
  }

  // Overloads share a box, also when their access differs. It belongs where the most visible one does.
  const accessOf = (section: PageSection) => {
    const all = subjectsOf(model, section).map(({ access }) => access);
    return all.includes("public") ? "public" : all.includes("protected") ? "protected" : "private";
  };
  const nested = nestedPages(model, page).map((entry) => {
    const symbol = symbolOf(model, entry.symbol ?? "");
    return { entry, access: symbol.access, block: symbol.section === null ? undefined : model.namedSections[symbol.section] };
  });
  const blocks = [...new Set([...sections.flatMap(blocksOf), ...nested.flatMap(({ block }) => block ?? [])])];
  const described = new Set<NamedSection>();
  return filled(ACCESS.flatMap(({ access, title }) => {
    const members = sections.filter((section) => accessOf(section) === access);
    const pagesIn = (block?: NamedSection) => nested.filter((one) => one.access === access && one.block === block).map(({ entry }) => entry);
    const loose = members.filter((section) => blocksOf(section).length === 0);
    const kindOf = (section: PageSection) => subjectsOf(model, section)[0]?.kind ?? "macro";
    const partOf = (section: PageSection) => PARTS.find((part) => part.has(kindOf(section)))?.id;
    const hasDestructor = loose.some((section) => subjectsOf(model, section).some(({ kind }) => kind === "destructor"));
    const plain = access !== "public"
      ? [group(`${access}-members`, title, loose, { access, pages: pagesIn() })]
      : PARTS.map((part) =>
          group(
            part.id,
            part.id === "special-members" && hasDestructor ? "Constructors and destructor" : part.title,
            loose.filter((section) => partOf(section) === part.id),
            part.id === "member-types" ? { pages: pagesIn() } : {},
          ),
        );
    const named = blocks.flatMap((block) => {
      const list = members.filter((section) => blocksOf(section)[0] === block);
      const pages = pagesIn(block);
      // A block whose members are all shown with those of another one still has its description here.
      const isLost = access === "public" && ![...sections.map((section) => blocksOf(section)[0]), ...nested.map((one) => one.block)].includes(block);
      if (list.length + pages.length === 0 && !isLost) return [];
      const isFirst = !described.has(block);
      described.add(block);
      return [group(`named-${slug(block.title)}`, title === "" ? block.title : `${title}: ${block.title}`, list, { named: isFirst ? block : null, access, pages })];
    });
    return [...plain, ...named];
  }));
}

const blockOf = (model: Model, { section }: Symbol): NamedSection | undefined => (section === null ? undefined : model.namedSections[section]);

/**
 * The page that describes the `@name` block of a symbol, if that is no family. A symbol with a page of its own has the
 * block on the page of the class or namespace around it, and so do functions, whose pages show nothing else.
 */
export function blockPageOf(model: Model, symbol: Symbol): Page | undefined {
  const page = model.pages[model.placements[symbol.id]?.page ?? ""];
  if (!page || (page.symbol !== symbol.id && page.kind !== "function" && page.kind !== "family")) return page;
  const outer = model.placements[symbol.parent ?? ""];
  return outer ? model.pages[outer.page] : Object.values(model.pages).find(isGlobal);
}

/** The pages of the classes inside a class. */
const nestedPages = (model: Model, page: Page): Page[] =>
  Object.values(model.pages).filter(
    (other) => other.symbol !== null && other !== page && model.symbols[other.symbol]?.parent === page.symbol,
  );

// ---------------------------------------------------------------- relations

/** Everything that is on a page. What isn't has been left out on purpose, and must not show up in a list. */
const placed = (model: Model) => Object.values(model.symbols).filter(({ id }) => model.placements[id] !== undefined);

const mentions = (id: string, tokens: Token[]) => tokens.some((token) => token.kind === "symbol" && token.target === id);

/** The symbols that name a concept: `template<Concept T>`, `requires Concept<T>`, `Concept auto`, and other concepts. */
export function constrainedBy(model: Model, id: string): Symbol[] {
  return placed(model).filter((symbol) => symbol.id !== id && mentions(id, symbol.signature));
}

/** A concept's requirements, if any has a comment. Without comments, the definition shows them well enough. */
export const documentedRequirements = ({ requirements }: Symbol) =>
  requirements.some(({ docs }) => docs !== null) ? requirements : [];

export function specializationsOf(model: Model, id: string): Symbol[] {
  return placed(model).filter(({ specializationOf }) => specializationOf === id);
}

export function derivedFrom(model: Model, id: string): Symbol[] {
  return placed(model).filter(({ bases }) => bases.some(({ target }) => target === id));
}

/** The pages that a topic or namespace lists. */
export const childrenOf = (model: Model, page: Page): Page[] =>
  page.children.map((key) => {
    const child = model.pages[key];
    if (!child) throw new Error(`The model has no page ${key}, but ${page.key} lists it`);
    return child;
  });

export interface IndexPart {
  id: string;
  title: string;
  pages: Page[];
}

/** Pages under the heading that their kind has in an index. */
export const indexOf = (model: Model, page: Page): IndexPart[] => byKind(childrenOf(model, page));

function byKind(pages: Page[]): IndexPart[] {
  const titles: [Page["kind"][], string][] = [
    [["topic"], "Topics"],
    [["namespace"], "Namespaces"],
    [["concept"], "Concepts"],
    [["class"], "Classes"],
    [["family"], "Function families"],
    [["function"], "Functions"],
  ];
  return titles
    .map(([kinds, title]) => ({ id: partId(`index-${slug(title)}`), title, pages: pages.filter(({ kind }) => kinds.includes(kind)) }))
    .filter(({ pages }) => pages.length > 0);
}

/** Title of the page that lists everything, and of its part in the sidebar. */
export const INDEX_TITLE = "API reference";
/** With more pages than this, the first page lists only topics, namespaces and files. */
const INDEX_LIMIT = 500;

export const isGlobal = ({ kind, symbol }: Page) => kind === "namespace" && symbol === null;

/** The topics that are in no other, and one of those that are only in each other, so that each can be found. */
export function firstTopics(model: Model): Page[] {
  const topics = Object.values(model.pages).filter(({ kind }) => kind === "topic");
  const nested = new Set(topics.flatMap(({ children }) => children));
  const reached = new Set<Page>();
  const reach = (page: Page): void => {
    if (page.kind !== "topic" || reached.has(page)) return;
    reached.add(page);
    childrenOf(model, page).forEach(reach);
  };
  const first = topics.filter(({ key }) => !nested.has(key));
  first.forEach(reach);
  for (const page of topics) {
    if (reached.has(page)) continue;
    first.push(page);
    reach(page);
  }
  return first;
}

/** What is on the page that lists everything. Topics and namespaces inside others are on their pages. */
export function fullIndex(model: Model): IndexPart[] {
  const pages = Object.values(model.pages);
  const first = firstTopics(model);
  const top = pages.filter((page) => page.kind !== "topic" || first.includes(page));
  // The global scope has only what is in no namespace, such as macros.
  top.sort((a, b) => Number(isGlobal(a)) - Number(isGlobal(b)));
  return byKind(top.length > INDEX_LIMIT ? top.filter(({ kind }) => kind === "topic" || kind === "namespace") : top);
}

/** The headers whose comment about the file says something. */
export const documentedFiles = ({ files }: Model) =>
  Object.values(files).flatMap(({ path, include, docs }) => (docs !== null && docs.brief.length + docs.body.length > 0 ? [{ name: include ?? path, docs }] : []));

export const FILES_PART = { id: partId("index-files"), title: "Headers" };

export function indexHeadings(model: Model): Heading[] {
  const parts = [...fullIndex(model), ...(documentedFiles(model).length > 0 ? [FILES_PART] : [])];
  return parts.map(({ id, title }) => ({ depth: 2, slug: id, text: title }));
}

/** The symbol that gives a page its C++ name. */
function subjectOf(model: Model, page: Page): Symbol | null {
  const id = page.symbol ?? (page.kind === "function" ? page.sections[0]?.symbols[0] : undefined);
  return id === undefined ? null : symbolOf(model, id);
}

/** `a::b::` if all of these pages with a C++ name are in there. In a list of them it would only be noise. */
export function commonScope(model: Model, pages: Page[]): string {
  const scopes = pages.flatMap((page) => {
    const symbol = page.kind === "namespace" ? null : subjectOf(model, page);
    return symbol ? [symbol.qualifiedName.slice(0, symbol.qualifiedName.length - symbol.name.length)] : [];
  });
  const [first = "", ...others] = scopes;
  let scope = first;
  while (scope !== "" && !others.every((other) => other.startsWith(scope))) scope = scope.replace(/[^:]*::$/, "");
  return scope;
}

/**
 * For the search index: other ways to write a name than the one in a heading, as `b::c` for `a::b::c`. The index takes
 * that for one word, of which it knows only the beginning and its parts.
 */
export function searchNames(symbol: Symbol | null | undefined, heading: "full" | "short"): string | null {
  if (!symbol) return null;
  const { name, qualifiedName } = symbol;
  const scopes = qualifiedName.slice(0, qualifiedName.length - name.length).split("::").filter(Boolean);
  const names = scopes.map((_, at) => [...scopes.slice(at), name].join("::"));
  return names.slice(heading === "full" ? 1 : 0).join(" ") || null;
}

/** Topics that list a page. */
export const topicsOf = (model: Model, page: Page): Page[] =>
  Object.values(model.pages).filter(({ kind, children }) => kind === "topic" && children.includes(page.key));

/** What a page is about in a word, and the page of the class or namespace that this is in. */
export function contextOf(model: Model, page: Page): { kind: string; scope: Page | null; topics: Page[] } {
  const symbol = subjectOf(model, page);
  const outer = symbol?.parent ? model.placements[symbol.parent] : undefined;
  const scope = outer && outer.anchor === null ? (model.pages[outer.page] ?? null) : null;
  const words: Partial<Record<Page["kind"], string>> = { family: "function family", class: symbol?.kind ?? "class" };
  if (isGlobal(page)) return { kind: "Everything that is in no namespace", scope: null, topics: [] };
  const kind = (symbol && symbol.access !== "public" ? `${symbol.access} ` : "") + (words[page.kind] ?? page.kind);
  return { kind: kind.charAt(0).toUpperCase() + kind.slice(1), scope, topics: topicsOf(model, page) };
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

/**
 * Gives the headings in a comment the levels that they need in the page, where they are below a heading of `level`.
 * Whatever level the author starts with, and however many are left out, none is skipped for screen readers.
 */
export function settleHeadings(blocks: Block[], level: number): Block[] {
  const open: number[] = [];
  const settle = (list: Block[]): Block[] =>
    list.map((block): Block => {
      switch (block.type) {
        case "heading": {
          while ((open.at(-1) ?? 0) >= block.level) open.pop();
          open.push(block.level);
          return { ...block, level: Math.min(6, level + open.length) };
        }
        case "list":
          return { ...block, items: block.items.map(settle) };
        case "quote":
        case "note":
          return { ...block, children: settle(block.children) };
        default:
          return block;
      }
    });
  return settle(blocks);
}

// ---------------------------------------------------------------- contents list

/** The headings of a page with their levels, as Starlight's contents list wants them. */
export function headings(model: Model, page: Page): Heading[] {
  const list: Heading[] = [];
  const add = (depth: number, id: string, text: string) => list.push({ depth, slug: id, text });
  if (page.kind === "concept" && page.symbol !== null) {
    if (documentedRequirements(symbolOf(model, page.symbol)).length > 0) add(2, partId("requirements"), "Requirements");
    if (constrainedBy(model, page.symbol).length > 0) add(2, partId("constrained-by"), "Used by");
  }
  if (page.kind === "topic" || page.kind === "namespace") {
    for (const { id, title } of indexOf(model, page)) add(2, id, title);
  }
  for (const group of outline(model, page)) {
    if (group.title !== null) add(2, group.id, group.title);
    for (const { anchor, title } of group.sections) add(group.title === null ? 2 : 3, anchor, title);
  }
  if (page.kind === "class" && page.symbol !== null) {
    if (specializationsOf(model, page.symbol).length > 0) add(2, partId("specializations"), "Specializations");
    if (derivedFrom(model, page.symbol).length > 0) add(2, partId("derived"), "Derived classes");
  }
  return list;
}

/** Splits a name where it may break: after `_`, `::` and `,`, around `<`, and where `CamelCase` or `HTTPServer` has a new word. */
export const splitName = (name: string): string[] =>
  name.split(/(?<=_|::|,|<)|(?=<)|(?<=[a-z\d])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])/).filter((part) => part !== "");

/** Whether the title of a page is a C++ name, and not words. */
export const isNamed = (page: Page) => page.symbol !== null || page.kind === "function";
