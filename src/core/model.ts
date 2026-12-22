/** The model that stages 2 to 6 produce and the site renders. JSON, versioned, and free of HTML. */

import type { Access, BaseClass, Param, SourceRange, SymbolKind, TemplateParam, Token } from "./raw.ts";

export const MODEL_VERSION = 1;

// ---------------------------------------------------------------- documentation

/** Outcome of looking up a name that is only text. `target` is set only for exactly one visible match. */
export interface SymbolRef {
  query: string;
  target: string | null;
  status: "resolved" | "unresolved" | "ambiguous" | "pending";
}

export type Inline =
  | { type: "text"; text: string }
  | { type: "emphasis"; children: Inline[] }
  | { type: "strong"; children: Inline[] }
  | { type: "strikethrough"; children: Inline[] }
  /** Inline code. `ref` is set when it names a symbol that should become a link. */
  | { type: "code"; text: string; ref: SymbolRef | null }
  | { type: "math"; tex: string }
  | { type: "link"; url: string; title: string | null; children: Inline[] }
  /** `@ref`, `@see` and plain names that resolved. */
  | { type: "symbol"; ref: SymbolRef; children: Inline[] }
  | { type: "image"; url: string; alt: string; title: string | null }
  | { type: "anchor"; id: string }
  | { type: "break" }
  /** Raw HTML, shown as text unless it is allowed explicitly. */
  | { type: "html"; html: string }
  /** An unsupported command, shown as written. */
  | { type: "unknown-command"; text: string };

export type NoteKind =
  | "note" | "warning" | "attention" | "remark" | "deprecated" | "since" | "todo" | "see" | "par"
  | "pre" | "post" | "invariant";

export type Block =
  | { type: "paragraph"; children: Inline[] }
  | { type: "heading"; level: number; children: Inline[] }
  | { type: "list"; ordered: boolean; start: number; items: Block[][] }
  | { type: "table"; align: ("left" | "right" | "center" | null)[]; header: Inline[][]; rows: Inline[][][] }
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

export interface Symbol {
  id: string;
  /** Always `"main"` for now; see section 6.2. */
  library: string;
  kind: SymbolKind;
  name: string;
  specializationArgs: string | null;
  qualifiedName: string;
  parent: string | null;
  access: Access;
  signature: Token[];
  templateParams: TemplateParam[];
  constraints: Token[][];
  params: Param[];
  returnType: Token[] | null;
  type: Token[] | null;
  attributes: string[];
  /** `const`, `volatile`, `&` and `&&` after the parameters of a member function, in source order. */
  qualifiers: string[];
  bases: BaseClass[];
  requirements: { tokens: Token[]; docs: Documentation | null }[];
  specializationOf: string | null;
  docs: Documentation | null;
  /** The declaration that carries the documentation, or else the definition. */
  location: SourceRange;
  include: string | null;
  /** Ids of Doxygen groups that contain it. */
  groups: string[];
  /** Id of the `@name` section that contains it. */
  section: string | null;
  isFriend: boolean;
  /** True for anonymous namespaces, classes, unions and enums. `name` is then empty. */
  isAnonymous: boolean;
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

/** An `@name` block. */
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

export type PageKind = "class" | "concept" | "family" | "function" | "topic" | "namespace";

/** One bounded box on a page: a function name with all its overloads, or one other symbol. */
export interface PageSection {
  anchor: string;
  title: string;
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
  /** Symbol that the page is about; null for families and topics. */
  symbol: string | null;
  group: string | null;
  namedSection: string | null;
  docs: Documentation | null;
  sections: PageSection[];
  /** On topic and namespace pages: keys of the pages that they list. */
  children: string[];
}

/** Where a symbol is shown. */
export interface Placement {
  page: string;
  anchor: string | null;
}

export type SuppressionRule =
  | "undocumented" | "protected" | "private" | "internal-namespace" | "internal-command"
  | "outside-namespaces" | "anonymous" | "hidden-parent";

export interface Suppressed {
  id: string;
  qualifiedName: string;
  kind: SymbolKind;
  rule: SuppressionRule;
}

// ---------------------------------------------------------------- problems

export type RuleName =
  | "unresolved-link" | "param-mismatch" | "param-missing" | "family-first-member" | "group-unbalanced"
  | "family-conflict" | "unit-suspect" | "math-invalid" | "unknown-command" | "orphan-comment"
  | "undocumented" | "clang-error" | "skipped-code" | "unhandled-declaration" | "invariant";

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

export interface Model {
  version: typeof MODEL_VERSION;
  symbols: Record<string, Symbol>;
  groups: Record<string, Group>;
  namedSections: Record<string, NamedSection>;
  pages: Record<string, Page>;
  placements: Record<string, Placement>;
  suppressed: Suppressed[];
  problems: Problem[];
}
