/** The model that stages 2 to 6 produce and the site renders. JSON, versioned, and free of HTML. */

import type { Access, BaseClass, Param, SourceRange, SymbolKind, TemplateParam, Token } from "./raw.ts";

export const MODEL_VERSION = 1;

// ---------------------------------------------------------------- documentation

/**
 * Outcome of looking up a name that is only text. The parser writes `pending`; a finished model has none of those.
 * When it is resolved, link to `place`. Otherwise show the text without a link.
 */
export interface SymbolRef {
  query: string;
  /** Id of the only visible match, or of the first overload. Null for a group or an anchor, which `@ref` can name too. */
  target: string | null;
  status: "resolved" | "unresolved" | "ambiguous" | "pending";
  /** Set exactly when it is resolved. `page` is `""` for the overview, on which `Model.mainPage` stands. For the name of several overloads, the section that they share. */
  place?: { page: string; anchor: string | null };
  /** Only before it is looked up: a name in the text of `@see`, which means a symbol rather than a group or an anchor. */
  isPlain?: true;
}

export type Inline =
  /** `isPlain` for a name that must not become a link: `%Box`. */
  | { type: "text"; text: string; isPlain?: true }
  | { type: "emphasis"; children: Inline[] }
  | { type: "strong"; children: Inline[] }
  | { type: "strikethrough"; children: Inline[] }
  | { type: "subscript" | "superscript"; children: Inline[] }
  /** Inline code. `ref` is set when it names a symbol that should become a link. */
  | { type: "code"; text: string; ref: SymbolRef | null }
  | { type: "math"; tex: string }
  | { type: "link"; url: string; title: string | null; children: Inline[] }
  /** `@ref`, `@see` and plain names that resolved. */
  | { type: "symbol"; ref: SymbolRef; children: Inline[] }
  | Image
  /** `@cite`. `number` is that of the entry in `Model.references`; null if there is none. */
  | { type: "citation"; key: string; number: number | null }
  /** `title` is that of the heading in which it stands first, as plain text. */
  | { type: "anchor"; id: string; title?: string }
  | { type: "break" }
  /** HTML that is not understood, such as its comments, shown as text. */
  | { type: "html"; html: string }
  /** An unsupported command, shown as written. */
  | { type: "unknown-command"; text: string };

/**
 * A picture. For one of `@image`, `url` is the name of the file as it is written, until the loader has found it: then
 * `asset` is what it is called on the site, below the API pages.
 */
export interface Image {
  type: "image";
  url: string;
  alt: string;
  title: string | null;
  isFile?: true;
  asset?: string;
  /** The real width and height in pixels, as far as they are known. */
  size?: [number, number];
  /** How wide to show it: `300px` or `50%`. */
  width?: string;
}

/** A cell of a table over several columns or rows. Row 0 is the header. */
export interface CellSpan {
  row: number;
  cell: number;
  columns: number;
  rows: number;
}

export type NoteKind =
  | "note" | "warning" | "attention" | "remark" | "deprecated" | "since" | "todo" | "see" | "par"
  | "pre" | "post" | "invariant";

export type Block =
  | { type: "paragraph"; children: Inline[] }
  | { type: "heading"; level: number; children: Inline[] }
  | { type: "list"; ordered: boolean; start: number; items: Block[][] }
  /** One that was written in HTML may have no header. */
  | { type: "table"; align: ("left" | "right" | "center" | null)[]; header: Inline[][]; rows: Inline[][][]; caption?: Inline[]; spans?: CellSpan[] }
  /** `@image`. `children` is only the picture. */
  | { type: "figure"; children: Inline[]; caption: string | null }
  | { type: "math"; tex: string }
  | { type: "code"; lang: string; text: string }
  /** `@snippet`; the loader fills `text`, because core does not read files. */
  | { type: "snippet"; file: string; tag: string | null; lang: string; text: string | null }
  | { type: "verbatim"; text: string }
  | { type: "quote"; children: Block[] }
  | { type: "rule" }
  | { type: "html"; html: string }
  /** `title` is only for `par`. */
  | { type: "note"; kind: NoteKind; title: Inline[] | null; children: Block[] };

/** A unit such as `J/(mol K)`, parsed by the grammar in section 7.3. */
export interface Unit {
  /** As written, without brackets. `-` means dimensionless. */
  source: string;
  factors: { symbol: string; power: number }[];
}

export interface DocParam {
  /** `@param x, y` documents several. */
  names: string[];
  direction: "in" | "out" | "in,out" | null;
  description: Block[];
  unit: Unit | null;
  line: number;
}

export interface Documentation {
  brief: Inline[];
  /** Everything after the brief, in source order, notes and conditions included. */
  body: Block[];
  params: DocParam[];
  tparams: DocParam[];
  returns: { description: Block[]; unit: Unit | null } | null;
  retvals: { value: string; description: Block[] }[];
  throws: { type: string; ref: SymbolRef; description: Block[] }[];
  /** Unit at the end of the brief; only for variables, fields and enumerators. */
  unit: Unit | null;
  /** Where the comment is. */
  range: SourceRange;
}

// ---------------------------------------------------------------- symbols

/**
 * A visible symbol, made from all its declarations. In every list of `Token`s, a `symbol` token leads to a visible
 * symbol: names of hidden symbols and of other libraries have become text.
 */
export interface Symbol {
  id: string;
  /** Always `"main"` for now; see section 6.2. */
  library: string;
  kind: SymbolKind;
  name: string;
  specializationArgs: string | null;
  /** The name to show. Unlike in `RawDecl`, without inline namespaces, unless they tell two things apart. */
  qualifiedName: string;
  /**
   * Id of the class, enum or namespace before its name in `qualifiedName`; null in the global scope. It is the only id
   * here, besides the next one, that can be of a hidden symbol: a namespace outside the documented ones.
   */
  parent: string | null;
  /** Id of the inline namespace that it is directly in, when `qualifiedName` leaves that out. See `Model.inlineNamespaces`. */
  inlineNamespace?: string;
  /** The value of an enumerator that has none in its signature, as a decimal number. Not for those in templates. */
  value?: string;
  access: Access;
  signature: Token[];
  templateParams: TemplateParam[];
  constraints: Token[][];
  params: Param[];
  returnType: Token[] | null;
  type: Token[] | null;
  attributes: string[];
  qualifiers: string[];
  /** `target` is null for hidden base classes too. */
  bases: BaseClass[];
  requirements: { tokens: Token[]; docs: Documentation | null }[];
  /** Null for a hidden template too. */
  specializationOf: string | null;
  docs: Documentation | null;
  /** The declaration that carries the documentation, or else the definition. */
  location: SourceRange;
  /** For classes and enums, of the header with the definition. For others, of the one with the declaration. */
  include: string | null;
  /** Ids of Doxygen groups that contain it. */
  groups: string[];
  /** Id of the `@name` section that contains it. Null for a block in a hidden class. */
  section: string | null;
  isFriend: boolean;
  /** Ids of the visible classes that have a function as their friend, in any of its declarations. Absent for none. */
  friendOf?: string[];
  isAnonymous: boolean;
  /** Using declarations of a class. Absent for none. */
  usings?: Using[];
}

/** A using declaration in a class, such as `using Base::go;`. */
export interface Using {
  /** That of the member. For constructors, that of the base class or of an alias for it. */
  name: string;
  access: Access;
  /** Whether it means the constructors of a base class. */
  isConstructor: boolean;
  signature: Token[];
  /** Ids of the members that it names, or of the class with the constructors. Only visible ones, so there may be none. */
  targets: string[];
  docs: Documentation | null;
  /** Id of the `@name` section that contains it. */
  section: string | null;
  location: SourceRange;
}

/** A `@defgroup`. */
export interface Group {
  id: string;
  title: string;
  docs: Documentation | null;
  parents: string[];
  isFamily: boolean;
  location: SourceRange;
}

/** An `@name` block. Those in hidden classes and namespaces are left out. */
export interface NamedSection {
  id: string;
  title: string;
  docs: Documentation | null;
  /** Enclosing class, for a section on a class page; null when the block is outside classes. */
  parent: string | null;
  isFamily: boolean;
  location: SourceRange;
}

// ---------------------------------------------------------------- pages

/** `text` is one from a comment with `@page`. */
export type PageKind = "class" | "concept" | "family" | "function" | "topic" | "namespace" | "text";

/**
 * One bounded box on a page: a function name with all its overloads, an enum with its enumerators, or one other
 * symbol.
 */
export interface PageSection {
  anchor: string;
  /** The name, such as `operator==`. Something anonymous is called after what it is, such as `(union)`. */
  title: string;
  /** Overloads with documentation come first. An enum comes before its enumerators. */
  symbols: string[];
}

export interface Page {
  /** Stable key, equal to `path`. */
  key: string;
  kind: PageKind;
  /** Path below the configured route, without slashes at either end, such as `fugacity/PengRobinson`. */
  path: string;
  /** Full C++ name, or the family's or topic's title. */
  title: string;
  /** Symbol that the page is about; null for families, topics, pages from comments and the page of the global scope. */
  symbol: string | null;
  group: string | null;
  namedSection: string | null;
  docs: Documentation | null;
  /** In the order of the headers. On class pages, these are the members. */
  sections: PageSection[];
  /** Keys of the pages to list: what a topic or namespace contains; nested classes and specialisations of a class. */
  children: string[];
}

/** Where a symbol is shown. */
export interface Placement {
  page: string;
  /** Leads to this very symbol, such as one overload. Null when the page is about it. */
  anchor: string | null;
  /** Anchor of the section that it is in; null when it is in none. */
  section: string | null;
}

export type SuppressionRule =
  | "undocumented" | "protected" | "private" | "internal-namespace" | "internal-command"
  | "outside-namespaces" | "anonymous" | "hidden-parent";

export interface Suppressed {
  id: string;
  /** In full, as in `RawDecl`, with the arguments of a specialisation. */
  qualifiedName: string;
  kind: SymbolKind;
  rule: SuppressionRule;
  /** Only for inline namespaces, which names can leave out. */
  isInline?: true;
}

// ---------------------------------------------------------------- problems

export type RuleName =
  | "unresolved-link" | "param-mismatch" | "param-missing" | "family-first-member" | "group-unbalanced"
  | "family-conflict" | "unit-suspect" | "math-invalid" | "unknown-command" | "malformed-command"
  | "orphan-comment" | "undocumented" | "clang-error" | "skipped-code" | "unhandled-declaration" | "missing-snippet"
  | "left-out" | "missing-image" | "missing-source" | "low-contrast" | "invariant";

export interface Problem {
  rule: RuleName;
  severity: "error" | "warning";
  message: string;
  suggestion: string | null;
  file: string | null;
  line: number;
  column: number;
}

// ---------------------------------------------------------------- everything

/** A header or comment file. `docs` come from comments with `@file`, and from the one that opens the file. */
export interface SourceFile {
  path: string;
  /** What to write in `#include <...>`; null for files that are in no include folder. */
  include: string | null;
  docs: Documentation | null;
}

/** An entry of the bibliography that a visible comment cites. */
export interface Reference {
  key: string;
  number: number;
  /** Authors, title and so on. */
  text: Inline[];
}

export interface Model {
  version: typeof MODEL_VERSION;
  /** By path. All that were read. */
  files: Record<string, SourceFile>;
  symbols: Record<string, Symbol>;
  groups: Record<string, Group>;
  namedSections: Record<string, NamedSection>;
  pages: Record<string, Page>;
  /** From `@mainpage`, for the overview, which is no page of the model. Missing if there is none. `title` can be empty. */
  mainPage?: { title: string; docs: Documentation | null };
  placements: Record<string, Placement>;
  suppressed: Suppressed[];
  /**
   * Inline namespaces that have no page, because everything in them is shown in the scope around them. Links to one go
   * there. Missing if there are none.
   */
  inlineNamespaces?: Pick<Suppressed, "id" | "qualifiedName">[];
  /** In the order of their numbers. Missing if there are none. */
  references?: Reference[];
  problems: Problem[];
}
