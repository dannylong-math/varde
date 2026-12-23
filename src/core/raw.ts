/**
 * What stage 1 (reading code) hands to the pure stages. Plain JSON data only.
 *
 * All offsets are UTF-16 indexes into `RawFile.text`, never UTF-8 bytes.
 */

/** A stretch of source text. `start` is inclusive and `end` exclusive; lines and columns count from 1. */
export interface SourceRange {
  file: string;
  start: number;
  end: number;
  line: number;
  column: number;
  endLine: number;
}

/** One piece of a signature. Joined together, the `text`s give the source back, apart from white space. */
export type Token =
  | { kind: "text"; text: string }
  /** A name that Clang resolved. `target` may be a symbol that is not documented, such as one from `std`. */
  | { kind: "symbol"; text: string; target: string }
  /** The name of one of the declaration's own parameters or template parameters. */
  | { kind: "param"; text: string };

export type SymbolKind =
  | "namespace"
  | "class"
  | "struct"
  | "union"
  | "concept"
  | "function"
  | "method"
  | "constructor"
  | "destructor"
  | "conversion"
  | "deduction-guide"
  | "variable"
  | "field"
  | "type-alias"
  | "enum"
  | "enumerator"
  | "macro";

export type Access = "public" | "protected" | "private";

export interface Param {
  /** Null when the parameter is unnamed. */
  name: string | null;
  /** The type, without the name, default value or a pack's name. */
  type: Token[];
  default: Token[] | null;
  range: SourceRange;
}

export interface TemplateParam {
  kind: "type" | "value" | "template";
  name: string | null;
  /** Everything before the name, such as `typename`, `EquationOfState` or `std::size_t`. */
  introducer: Token[];
  isPack: boolean;
  default: Token[] | null;
  range: SourceRange;
}

export interface BaseClass {
  access: Access;
  isVirtual: boolean;
  type: Token[];
  /** Id of the base class or of the template it is made from; null when it is dependent. */
  target: string | null;
}

/** A requirement in the body of a concept's `requires { ... }`. A comment can belong to one. */
export interface Requirement {
  tokens: Token[];
  range: SourceRange;
}

/** One declaration as written. Redeclarations share an `id` and are separate entries. */
export interface RawDecl {
  /** Clang's USR. For macros, which can repeat, still the USR. */
  id: string;
  kind: SymbolKind;
  /** Unqualified name as written in C++, such as `operator==` or `PengRobinson`. No template arguments. */
  name: string;
  /** For specialisations, the arguments as written, such as `<double, 2>`; otherwise null. */
  specializationArgs: string | null;
  /** `fugacity::PengRobinson`, without template arguments. */
  qualifiedName: string;
  /** Id of the enclosing class, enum or namespace; null in the global scope. */
  parent: string | null;
  access: Access;
  /** The whole declaration, starting at `template`, attributes or specifiers, including any body and `;`. */
  range: SourceRange;
  /** Where the name itself is. */
  nameRange: SourceRange;
  isDefinition: boolean;
  /**
   * The declaration as written, from the start of `range` up to the body, member initialisers or `;`.
   * It includes template header, attributes and requires clauses, but no comments. Classes stop after
   * their bases, concepts include their definition, and variables and fields include their initialiser.
   */
  signature: Token[];
  templateParams: TemplateParam[];
  /** Requires clauses, leading and trailing, without the keyword. */
  constraints: Token[][];
  params: Param[];
  returnType: Token[] | null;
  /** Type of a variable, field or non-type entity; aliased type of an alias; underlying type of an enum. */
  type: Token[] | null;
  /** Attributes and specifiers, such as `nodiscard`, `constexpr`, `static`, `noexcept`, `explicit`, `= default`. */
  attributes: string[];
  bases: BaseClass[];
  requirements: Requirement[];
  /** Id of the primary template, for full and partial specialisations. */
  specializationOf: string | null;
  /** True for friends declared inside a class; `parent` is then the scope that they really belong to. */
  isFriend: boolean;
  /** True for anonymous namespaces, classes, unions and enums. `name` is then empty. */
  isAnonymous: boolean;
}

export interface RawFile {
  /** Path relative to the project root, with forward slashes. */
  path: string;
  text: string;
  /** What to write in `#include <...>`; null for comment-only files. */
  include: string | null;
  /** Line ranges that the preprocessor skipped. */
  skipped: { startLine: number; endLine: number }[];
}

export interface RawDiagnostic {
  severity: "warning" | "error" | "fatal";
  message: string;
  file: string | null;
  line: number;
  column: number;
}

/** A cursor kind that the reader met but deliberately or accidentally did not turn into a declaration. */
export interface UnhandledKind {
  kind: string;
  file: string;
  line: number;
}

export interface RawProgram {
  files: RawFile[];
  /** In order of file, then position. */
  decls: RawDecl[];
  diagnostics: RawDiagnostic[];
  unhandled: UnhandledKind[];
}
