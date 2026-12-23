/** Decides what is on a page and in which order. The contents list uses the same data, so that both agree. */
import type { Block, Documentation, Image, Model, NamedSection, Page, PageSection, Placement, Symbol, Using } from "../core/model.ts";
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
  /** What a class makes visible, or hides, of its base classes. */
  usings: Using[];
}

const ROWS: SymbolKind[] = ["field", "variable", "enumerator", "type-alias"];
const TYPES: SymbolKind[] = ["class", "struct", "union", "enum", "type-alias", "concept"];

function symbolOf(model: Model, id: string): Symbol {
  const symbol = model.symbols[id];
  if (!symbol) throw new Error(`The model has no symbol ${id}, but a page shows it`);
  return symbol;
}

/** What the functions below look up. Finding it anew for each page would take most of the time for a big library. */
interface Relations {
  /** Everything that is on a page. What isn't has been left out on purpose, and must not show up in a list. */
  placed: Symbol[];
  /** By the id of the class, enum or namespace around them. */
  members: Map<string, Symbol[]>;
  /** The pages of classes and concepts, by the id of the class or namespace around them. */
  pages: Map<string | null, Page[]>;
  /** Topics, and pages from comments, by the key of a page that they list. */
  topics: Map<string, Page[]>;
  /** By the id of the class. */
  specializations: Map<string, Symbol[]>;
  derived: Map<string, Symbol[]>;
  operatorsAndFriends: Map<string, Symbol[]>;
  /** Pages of what is in a `@name` block, by the page that describes the block, if that is another one. */
  elsewhere: Map<Page, { block: NamedSection; own: Page }[]>;
  global: Page | undefined;
  /** What `outline` has found. */
  outlines: Map<Page, PageGroup[]>;
}

/** The development server makes a new model for each change, and never changes one. */
const known = new WeakMap<Model, Relations>();

function relationsOf(model: Model): Relations {
  let relations = known.get(model);
  if (!relations) {
    relations = relate(model);
    known.set(model, relations);
    // This looks up the pages of blocks, for which it needs the others.
    for (const symbol of Object.values(model.symbols)) {
      const block = blockOf(model, symbol);
      const own = model.pages[model.placements[symbol.id]?.page ?? ""];
      const page = block && !block.isFamily && own ? blockPageOf(model, symbol) : undefined;
      if (!block || !own || !page || page === own) continue;
      relations.elsewhere.set(page, [...(relations.elsewhere.get(page) ?? []), { block, own }]);
    }
  }
  return relations;
}

function relate(model: Model): Relations {
  const placed = Object.values(model.symbols).filter(({ id }) => model.placements[id] !== undefined);
  const pages = Object.values(model.pages);
  return {
    placed,
    elsewhere: new Map(),
    global: pages.find(isGlobal),
    outlines: new Map(),
    members: groupBy(placed, ({ parent }) => (parent === null ? [] : [parent])),
    pages: groupBy(pages, ({ symbol }) => (symbol !== null && model.symbols[symbol] ? [model.symbols[symbol].parent] : [])),
    topics: groupBy(pages.filter(isTree), ({ children }) => children),
    specializations: groupBy(placed, ({ specializationOf }) => (specializationOf === null ? [] : [specializationOf])),
    derived: groupBy(placed, ({ bases }) => bases.flatMap(({ target }) => target ?? [])),
    operatorsAndFriends: groupBy(placed.filter(({ kind }) => kind === "function"), (symbol) => [
      ...(symbol.friendOf ?? []),
      ...(isOperator(symbol) ? symbol.params.flatMap(({ type }) => classOf(model, type) ?? []) : []),
    ]),
  };
}

/** Each item under each of its keys, once, in the same order. */
function groupBy<K, T>(items: readonly T[], keysOf: (item: T) => readonly K[]): Map<K, T[]> {
  const groups = new Map<K, T[]>();
  for (const item of items) {
    for (const key of new Set(keysOf(item))) {
      const group = groups.get(key);
      if (group) group.push(item);
      else groups.set(key, [item]);
    }
  }
  return groups;
}

/** Enums, and unions and classes without a name, have no page. Their small members are in their box. */
const isContainer = ({ kind, isAnonymous }: Symbol) => kind === "enum" || isAnonymous;

/** What is shown inside the box of a symbol, as rows of a table. */
export function membersOf(model: Model, symbol: Symbol): Symbol[] {
  const page = model.placements[symbol.id]?.page;
  if (page === undefined || !isContainer(symbol)) return [];
  return (relationsOf(model).members.get(symbol.id) ?? []).filter(
    (member) => ROWS.includes(member.kind) && model.placements[member.id]?.page === page,
  );
}

/** The symbols that a section is about: an enum, without its enumerators. */
export function subjectsOf(model: Model, { symbols }: PageSection): Symbol[] {
  const all = symbols.map((id) => symbolOf(model, id));
  return all.filter((symbol) => !all.some((other) => other.id === symbol.parent && membersOf(model, other).includes(symbol)));
}

/** What has no box of its own, by the `@name` block around it in the enum or class. That around the whole is no such block. */
export function blocksOfMembers(model: Model, members: Symbol[], subjects: Symbol[]): { block: NamedSection | null; members: Symbol[] }[] {
  const outer = new Set(subjects.map(({ section }) => section));
  const idOf = ({ section }: Symbol) => (outer.has(section) ? null : section);
  return [...new Set(members.map(idOf))].map((id) => ({ block: id === null ? null : (model.namedSections[id] ?? null), members: members.filter((member) => idOf(member) === id) }));
}

/** The same for using declarations, of a class without a page. */
export function blocksOfUsings(model: Model, subjects: Symbol[]): { block: NamedSection | null; usings: Using[] }[] {
  const all = subjects.flatMap(({ usings = [] }) => usings);
  const outer = new Set(subjects.map(({ section }) => section));
  const idOf = ({ section }: Using) => (outer.has(section) ? null : section);
  return [...new Set(all.map(idOf))].map((id) => ({ block: id === null ? null : (model.namedSections[id] ?? null), usings: all.filter((using) => idOf(using) === id) }));
}

const PARTS = [
  { id: "member-types", title: "Types", has: (kind: SymbolKind) => TYPES.includes(kind) },
  { id: "data-members", title: "Data members", has: (kind: SymbolKind) => kind === "field" || kind === "variable" },
  { id: "special-members", title: "Constructors", has: (kind: SymbolKind) => kind === "constructor" || kind === "destructor" },
  { id: "member-functions", title: "Member functions", has: (kind: SymbolKind) => kind === "method" || kind === "conversion" },
  { id: "inherited", title: "Inherited members", has: () => false },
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
  const { outlines } = relationsOf(model);
  const found = outlines.get(page) ?? findOutline(model, page);
  outlines.set(page, found);
  return found;
}

function findOutline(model: Model, page: Page): PageGroup[] {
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
      usings: [],
      ...extra,
    };
  };
  const filled = (groups: PageGroup[]) =>
    groups.filter(({ pages, rows, sections, usings, named }) => pages.length + rows.length + sections.length + usings.length > 0 || named?.docs);

  // Overloads can be in different `@name` blocks. They stay together, in the first one.
  const blocksOf = (section: PageSection) =>
    subjectsOf(model, section).map(({ section: id }) => (id === null ? undefined : model.namedSections[id])).filter((block) => block !== undefined);

  if (page.kind !== "class") {
    if (page.kind !== "topic" && page.kind !== "namespace") return filled([group("defined-here", null, sections)]);
    // A block of only variables, for example, is not a family. Of those with classes, only the description is missing.
    const elsewhere = relationsOf(model).elsewhere.get(page) ?? [];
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
  const usings = usingsOf(model, page).map((entry) => ({ entry, access: entry.access, block: entry.section === null ? undefined : model.namedSections[entry.section] }));
  const blocks = [...new Set([...sections.flatMap(blocksOf), ...[...nested, ...usings].flatMap(({ block }) => block ?? [])])];
  const described = new Set<NamedSection>();
  return filled(ACCESS.flatMap(({ access, title }) => {
    const members = sections.filter((section) => accessOf(section) === access);
    const pagesIn = (block?: NamedSection) => nested.filter((one) => one.access === access && one.block === block).map(({ entry }) => entry);
    const usingsIn = (block?: NamedSection) => usings.filter((one) => one.access === access && one.block === block).map(({ entry }) => entry);
    const loose = members.filter((section) => blocksOf(section).length === 0);
    const kindOf = (section: PageSection) => subjectsOf(model, section)[0]?.kind ?? "macro";
    const partOf = (section: PageSection) => PARTS.find((part) => part.has(kindOf(section)))?.id;
    const hasDestructor = loose.some((section) => subjectsOf(model, section).some(({ kind }) => kind === "destructor"));
    const plain = access !== "public"
      ? [group(`${access}-members`, title, loose, { access, pages: pagesIn(), usings: usingsIn() })]
      : PARTS.map((part) =>
          group(
            part.id,
            part.id === "special-members" && hasDestructor ? "Constructors and destructor" : part.title,
            loose.filter((section) => partOf(section) === part.id),
            part.id === "member-types" ? { pages: pagesIn() } : part.id === "inherited" ? { usings: usingsIn() } : {},
          ),
        );
    const named = blocks.flatMap((block) => {
      const list = members.filter((section) => blocksOf(section)[0] === block);
      const pages = pagesIn(block);
      // A block whose members are all shown with those of another one still has its description here.
      const isLost = access === "public" && ![...sections.map((section) => blocksOf(section)[0]), ...[...nested, ...usings].map((one) => one.block)].includes(block);
      const own = usingsIn(block);
      if (list.length + pages.length + own.length === 0 && !isLost) return [];
      const isFirst = !described.has(block);
      described.add(block);
      return [group(`named-${slug(block.title)}`, title === "" ? block.title : `${title}: ${block.title}`, list, { named: isFirst ? block : null, access, pages, usings: own })];
    });
    return [...plain, ...named];
  }));
}

/** The using declarations that a page shows. */
const usingsOf = (model: Model, { symbol }: Page): Using[] => (symbol === null ? [] : (symbolOf(model, symbol).usings ?? []));

const blockOf = (model: Model, { section }: Symbol): NamedSection | undefined => (section === null ? undefined : model.namedSections[section]);

/**
 * The page that describes the `@name` block of a symbol, if that is no family. A symbol with a page of its own has the
 * block on the page of the class or namespace around it, and so do functions, whose pages show nothing else.
 */
export function blockPageOf(model: Model, symbol: Symbol): Page | undefined {
  const page = model.pages[model.placements[symbol.id]?.page ?? ""];
  if (!page || (page.symbol !== symbol.id && page.kind !== "function" && page.kind !== "family")) return page;
  const outer = model.placements[symbol.parent ?? ""];
  return outer ? model.pages[outer.page] : relationsOf(model).global;
}

/** The pages of the classes inside a class. */
const nestedPages = (model: Model, page: Page): Page[] =>
  (relationsOf(model).pages.get(page.symbol) ?? []).filter((other) => other !== page);

// ---------------------------------------------------------------- relations

const mentions = (id: string, tokens: Token[]) => tokens.some((token) => token.kind === "symbol" && token.target === id);

/** The symbols that name a concept: `template<Concept T>`, `requires Concept<T>`, `Concept auto`, and other concepts. */
export function constrainedBy(model: Model, id: string): Symbol[] {
  return relationsOf(model).placed.filter((symbol) => symbol.id !== id && mentions(id, symbol.signature));
}

/** A concept's requirements, if any has a comment. Without comments, the definition shows them well enough. */
export const documentedRequirements = ({ requirements }: Symbol) =>
  requirements.some(({ docs }) => docs !== null) ? requirements : [];

export function specializationsOf(model: Model, id: string): Symbol[] {
  return relationsOf(model).specializations.get(id) ?? [];
}

export function derivedFrom(model: Model, id: string): Symbol[] {
  return relationsOf(model).derived.get(id) ?? [];
}

const isClass = ({ kind }: Symbol) => kind === "class" || kind === "struct" || kind === "union";
const isOperator = ({ name }: Symbol) => /^operator(?!\w)/.test(name);

/** The class that a parameter is, or refers to. Not one that is only an argument of a template, as in `vector<Tree>`. */
function classOf(model: Model, type: Token[]): string | null {
  let depth = 0;
  for (const token of type) {
    if (depth === 0 && token.kind === "symbol" && model.symbols[token.target] && isClass(symbolOf(model, token.target))) return token.target;
    depth += token.text.split("<").length - token.text.split(">").length;
  }
  return null;
}

/**
 * Functions that belong to a class, but are no members and so on pages of their own: its friends, and the operators
 * that take it. One for each name: the first overload with a comment.
 */
export function operatorsAndFriends(model: Model, id: string): Symbol[] {
  const found = new Map<string, Symbol>();
  for (const symbol of relationsOf(model).operatorsAndFriends.get(id) ?? []) {
    const { page, section } = model.placements[symbol.id] as Placement;
    const key = `${page}#${section ?? ""}`;
    if (!found.get(key)?.docs) found.set(key, symbol.docs || !found.has(key) ? symbol : (found.get(key) as Symbol));
  }
  return [...found.values()];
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
  items: (Page | Symbol)[];
}

/** Pages under the heading that their kind has in an index. */
export const indexOf = (model: Model, page: Page): IndexPart[] => byKind(childrenOf(model, page));

/** @param symbols Those without a page of their own. */
function byKind(pages: Page[], symbols: Symbol[] = []): IndexPart[] {
  const small = smallKinds(symbols);
  const parts: [string, (Page | Symbol)[]][] = [
    ...([["text", "Pages"], ["topic", "Topics"], ["namespace", "Namespaces"], ["concept", "Concepts"], ["class", "Classes"]] as const).map(([kind, title]): [string, Page[]] => [title, pages.filter((page) => page.kind === kind)]),
    ...small.types,
    ...([["family", "Function families"], ["function", "Functions"]] as const).map(([kind, title]): [string, Page[]] => [title, pages.filter((page) => page.kind === kind)]),
    ...small.values,
  ];
  return parts.filter(([, items]) => items.length > 0).map(([title, items]) => ({ id: partId(`index-${slug(title)}`), title, items }));
}

/** What is only a section on the page of a topic or namespace, such as an enum. */
export const smallSymbols = (model: Model, page: Page): Symbol[] =>
  (page.kind === "topic" || page.kind === "namespace" ? outline(model, page).flatMap(({ sections }) => sections.flatMap((section) => subjectsOf(model, section).slice(0, 1))) : []);

const isConstant = ({ signature }: Symbol) => signature.some(({ kind, text }) => kind === "text" && /\bconst(expr)?\b/.test(text));

/** Those of `smallSymbols` by what they are, with the titles for lists of them. */
export function smallKinds(symbols: Symbol[]): Record<"types" | "values", [string, Symbol[]][]> {
  const of = (kind: SymbolKind) => symbols.filter((symbol) => symbol.kind === kind);
  const variables = of("variable");
  return {
    types: [["Enums", of("enum").filter(({ isAnonymous }) => !isAnonymous)], ["Type aliases", of("type-alias")]],
    values: [[variables.every(isConstant) ? "Constants" : "Variables", variables], ["Macros", of("macro")]],
  };
}

/** Title of the page that lists everything, unless `@mainpage` has one, and of its part in the sidebar. */
export const INDEX_TITLE = "API reference";
export const indexTitle = ({ mainPage }: Model): string => mainPage?.title || INDEX_TITLE;
/** With more entries than this, the first page lists only pages from comments, topics, namespaces and files. */
const INDEX_LIMIT = 500;

export const isGlobal = ({ kind, symbol }: Page) => kind === "namespace" && symbol === null;

/** Topics and pages from comments, which list others in the order of their author. */
const isTree = ({ kind }: Page): boolean => kind === "topic" || kind === "text";

/** What has a list of other pages. */
export const isIndex = (page: Page): boolean => isTree(page) || page.kind === "namespace";

/**
 * The pages from comments, and then the topics, that are in no other, and one of those that are only in each other, so
 * that each can be found.
 */
export function firstTopics(model: Model): Page[] {
  const topics = Object.values(model.pages).filter(isTree);
  const nested = new Set(topics.flatMap(({ children }) => children));
  const reached = new Set<Page>();
  const reach = (page: Page): void => {
    if (!isTree(page) || reached.has(page)) return;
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
  return first.sort((a, b) => Number(b.kind === "text") - Number(a.kind === "text"));
}

/** What is on the page that lists everything. Topics and namespaces inside others are on their pages. */
export function fullIndex(model: Model): IndexPart[] {
  const pages = Object.values(model.pages);
  const first = firstTopics(model);
  const top = pages.filter((page) => !isTree(page) || first.includes(page));
  // The global scope has only what is in no namespace, such as macros.
  top.sort((a, b) => Number(isGlobal(a)) - Number(isGlobal(b)));
  const symbols = pages.flatMap((page) => smallSymbols(model, page));
  return top.length + symbols.length > INDEX_LIMIT ? byKind(top.filter(isIndex)) : byKind(top, symbols);
}

/** The headers whose comment about the file says something. */
export const documentedFiles = ({ files }: Model) =>
  Object.values(files).flatMap(({ path, include, docs }) => (docs !== null && docs.brief.length + docs.body.length > 0 ? [{ name: include ?? path, docs }] : []));

export const FILES_PART = { id: partId("index-files"), title: "Headers" };

export const REFERENCES_TITLE = "References";
export const REFERENCES_PART = { id: partId("index-references"), title: REFERENCES_TITLE };

/** How large a picture is shown. The real height for that width keeps the text below it in its place while it loads. */
export function measuresOf({ size, width }: Image): { width?: number; height?: number; style?: string } {
  const [wide, high] = size ?? [];
  const pixels = width?.endsWith("px") ? parseFloat(width) : wide;
  return {
    ...(pixels === undefined ? {} : { width: Math.round(pixels) }),
    ...(pixels === undefined || wide === undefined || high === undefined ? {} : { height: Math.round((pixels * high) / wide) }),
    ...(width?.endsWith("%") ? { style: `width: ${width}` } : {}),
  };
}

/** What a picture without a description of its own is: what is written below it, or else what its file is called.
 * One that was not found is not shown, so it needs none. */
export const describePicture = (picture: Image, caption: string | null): Image =>
  picture.alt !== "" || (picture.isFile && picture.asset === undefined) ? picture : { ...picture, alt: caption ?? (picture.url.split("/").at(-1) as string).replace(/\.\w+$/, "").replace(/[-_]+/g, " ") };

/** Rows of a table with what each cell spans, and where its text stands: `align` is by column. */
export const rowsOf = ({ rows, header, align, spans = [] }: Extract<Block, { type: "table" }>) =>
  [header, ...rows].map((row, at) => {
    let column = 0;
    return row.map((content, cell) => {
      const { columns, rows: down } = spans.find((one) => one.row === at && one.cell === cell) ?? { columns: 1, rows: 1 };
      const place = align[column];
      column += columns;
      return { content, align: place, columns: columns > 1 ? columns : undefined, rows: down > 1 ? down : undefined };
    });
  });

/** Where an entry is on the page with the references. */
export const citationId = (key: string) => `cite-${key}`;

export const hasReferences = ({ references = [] }: Model) => references.length > 0;

export function indexHeadings(model: Model): Heading[] {
  const parts = [...fullIndex(model), ...(documentedFiles(model).length > 0 ? [FILES_PART] : []), ...(hasReferences(model) ? [REFERENCES_PART] : [])];
  return [...textHeadings(model.mainPage?.docs ?? null), ...parts.map(({ id, title }) => ({ depth: 2, slug: id, text: title }))];
}

/** The symbol that gives a page its C++ name. */
function subjectOf(model: Model, page: Page): Symbol | null {
  const id = page.symbol ?? (page.kind === "function" ? page.sections[0]?.symbols[0] : undefined);
  return id === undefined ? null : symbolOf(model, id);
}

/** `a::b::` if everything here with a C++ name is in there. In a list it would only be noise. Macros are in no scope. */
export function commonScope(model: Model, items: (Page | Symbol)[]): string {
  const scopes = items.flatMap((item) => {
    const symbol = "id" in item ? item : item.kind === "namespace" ? null : subjectOf(model, item);
    // The qualified name of something without a name is that of the scope around it.
    if (symbol?.kind === "macro" || symbol?.isAnonymous) return [];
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
  relationsOf(model).topics.get(page.key) ?? [];

/** The innermost scope that all of a family is in. */
function familyScope(model: Model, { sections }: Page): string | null {
  const outside = (id: string | null): string[] => (id === null ? [] : [id, ...outside(model.symbols[id]?.parent ?? null)]);
  const [first = [], ...others] = sections.flatMap(({ symbols }) => symbols).map((id) => symbolOf(model, id)).filter(({ kind }) => kind !== "macro").map(({ parent }) => outside(parent));
  return first.find((id) => others.every((ids) => ids.includes(id))) ?? null;
}

/** The header to include for all of these, or null if there is none or more than one. */
export function commonInclude(symbols: Symbol[]): string | null {
  const [first = null, ...others] = new Set(symbols.map(({ include }) => include));
  return others.length === 0 ? first : null;
}

/** The same for the page of a function or family. Other pages have things from many headers. */
export const pageInclude = (model: Model, page: Page): string | null =>
  page.kind === "function" || page.kind === "family" ? commonInclude(page.sections.flatMap((section) => subjectsOf(model, section))) : null;

/** What a page is about in a word, and the page of the class or namespace that this is in. */
export function contextOf(model: Model, page: Page): { kind: string; scope: Page | null; topics: Page[] } {
  const symbol = subjectOf(model, page);
  const parent = page.kind === "family" ? familyScope(model, page) : (symbol?.parent ?? null);
  const outer = parent === null ? undefined : model.placements[parent];
  const scope = outer && outer.anchor === null ? (model.pages[outer.page] ?? null) : null;
  const words: Partial<Record<Page["kind"], string>> = { family: "function family", text: "page", class: symbol?.kind ?? "class" };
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

/** The headings with an id in the comment about a page, as `Documentation` shows them below its title. */
function textHeadings(docs: Documentation | null): Heading[] {
  return settleHeadings(docs ? arrange(docs).text : [], 1).flatMap((block): Heading[] => {
    const anchor = block.type === "heading" ? block.children.find((child) => child.type === "anchor") : undefined;
    return block.type === "heading" && anchor?.title !== undefined ? [{ depth: block.level, slug: anchor.id, text: anchor.title }] : [];
  });
}

/** The headings of a page with their levels, as Starlight's contents list wants them. */
export function headings(model: Model, page: Page): Heading[] {
  const list: Heading[] = [];
  const add = (depth: number, id: string, text: string) => list.push({ depth, slug: id, text });
  list.push(...textHeadings(page.docs));
  if (page.kind === "concept" && page.symbol !== null) {
    if (documentedRequirements(symbolOf(model, page.symbol)).length > 0) add(2, partId("requirements"), "Requirements");
    if (constrainedBy(model, page.symbol).length > 0) add(2, partId("constrained-by"), "Used by");
  }
  if (isIndex(page)) {
    for (const { id, title } of indexOf(model, page)) add(2, id, title);
  }
  for (const group of outline(model, page)) {
    if (group.title !== null) add(2, group.id, group.title);
    for (const { anchor, title } of group.sections) add(group.title === null ? 2 : 3, anchor, title);
  }
  if (page.kind === "class" && page.symbol !== null) {
    if (operatorsAndFriends(model, page.symbol).length > 0) add(2, partId("operators-and-friends"), "Operators and friends");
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
