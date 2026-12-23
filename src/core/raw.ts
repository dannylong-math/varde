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

/**
 * One piece of a signature. Joined together, the `text`s give the source back, apart from comments, `RawFile.noise` and
 * white space: each stretch of those has become one space, inside a `text` token.
 */
export type Token =
  | { kind: "text"; text: string }
  /**
   * A name that Clang resolved. `target` may be a symbol that is not documented, such as one from `std`. In a
   * `signature`, the declared name itself is also one: a single token, with the declaration's own `id` as target.
   */
  | { kind: "symbol"; text: string; target: string }
  /** The name of a parameter or template parameter, of the declaration itself or of a template around it. */
  | { kind: "param"; text: string };

/** Data members are fields, also when they are static; other variables are variables. */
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
  /**
   * The type, without the name, default value, attributes and `this`, but with the `...` of a pack. A C-style
   * ellipsis is a last parameter without a name and with the type `...`. Empty for macros.
   */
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
  /**
   * Clang's USR. Where Clang gives several entities the same one, something is added after a `~`: a hash for
   * overloads and partial specialisations with constraints, for anonymous classes, for what is inside those, and for
   * conversions to a class; a number for a macro that is defined again.
   */
  id: string;
  kind: SymbolKind;
  /** Unqualified name as written in C++, such as `operator==` or `PengRobinson`. No template arguments. */
  name: string;
  /** For specialisations, the arguments as written, such as `<double, 2>`; otherwise null. */
  specializationArgs: string | null;
  /**
   * `fugacity::PengRobinson`, without template arguments. Anonymous scopes are left out, and the name of an
   * enumerator always goes through its enum.
   */
  qualifiedName: string;
  /** Id of the enclosing class, enum or namespace; null in the global scope. */
  parent: string | null;
  access: Access;
  /**
   * The whole declaration, starting at `template`, attributes or specifiers, including any body and `;`. In
   * `int a, *b;`, both start at `int`, and the first ends after the comma. Enumerators include their comma.
   */
  range: SourceRange;
  /** Where the name itself is; the keyword, such as `union`, if there is no name. */
  nameRange: SourceRange;
  /**
   * Also true for `= default` and `= delete`, as in the C++ standard. False for some functions with their body in the
   * text of a macro: Clang skips bodies, and it is not always clear from that text whose body it is.
   */
  isDefinition: boolean;
  /**
   * The declaration as written, from the start of `range` up to the body, member initialisers or `;`.
   * It includes template header, attributes and requires clauses, but no comments. Classes stop after
   * their bases, concepts include their definition, and variables and fields include their initialiser. Macros
   * stop before their replacement text. In `int a, *b;`, the signature of `b` is `int *b`. For a declaration that
   * comes out of a macro, it is the use of that macro.
   */
  signature: Token[];
  /** Not those of the class around a member that is defined outside it. */
  templateParams: TemplateParam[];
  /** Requires clauses, leading and trailing, without the keyword. As with `templateParams`, not those of the class. */
  constraints: Token[][];
  params: Param[];
  /** The trailing one if there is one. For conversions, the type that they convert to. */
  returnType: Token[] | null;
  /** Type of a variable, field or non-type entity; aliased type of an alias; underlying type of an enum. */
  type: Token[] | null;
  /**
   * The value of an enumerator that has none in its signature, as a decimal number. Absent for all others, and in
   * templates, where it can depend on the arguments.
   */
  value?: string;
  /**
   * Attributes and specifiers as written, such as `nodiscard`, `constexpr`, `static`, `noexcept`, `explicit`,
   * `override`, `= default` (also for `=default`), `= 0`, and macros that stand for them. An inline namespace always has
   * `inline`, also where only a macro or an earlier declaration says so.
   */
  attributes: string[];
  /** `const`, `volatile`, `&` and `&&` after the parameters of a member function, in source order. */
  qualifiers: string[];
  bases: BaseClass[];
  requirements: Requirement[];
  /**
   * Id of the primary template, for full and partial specialisations. For `template<> void A<int>::f()`, that of
   * `A::f`. Clang doesn't tell for variable templates: null when the primary one is not in a configured header.
   */
  specializationOf: string | null;
  /** True for friends declared inside a class; `parent` is then the scope that they really belong to. */
  isFriend: boolean;
  /** True for anonymous namespaces, classes, unions and enums. `name` is then empty. */
  isAnonymous: boolean;
}

/**
 * A using declaration in a class, such as `using Base::go;`, which gives an inherited member another access, or
 * `using enum E;`, which gives a class the enumerators.
 */
export interface RawUsing {
  /** Id of the class. */
  parent: string;
  access: Access;
  /** That of the member. For constructors, as written, so usually that of the base class. */
  name: string;
  /** Whether it means the constructors of a base class. */
  isConstructor: boolean;
  /** `using` and the name as written. Out of a macro, only the name. */
  signature: Token[];
  /**
   * Ids of the members with that name. None if it depends on the parameters of a template, and none for constructors
   * and `using enum E;`.
   */
  targets: string[];
  /** From `using`, or in `using A::a, A::b;` from the name after a comma, up to the `;` or comma. */
  range: SourceRange;
}

export interface RawFile {
  /** Path relative to the project root, with forward slashes. */
  path: string;
  text: string;
  /** What to write in `#include <...>`; null for comment-only files and for headers outside all include folders. */
  include: string | null;
  /** Lines that the preprocessor skipped, without the directives around them. Both ends are inclusive. */
  skipped: { startLine: number; endLine: number }[];
  /**
   * Code that says nothing to a reader, in order. It counts as a comment, so no declaration starts with it and no
   * signature shows it. These are macros without arguments that stand for nothing here, or only for what a linker needs
   * to know, such as `__declspec(dllexport)`, and macros and `_Pragma`s that stand for a pragma, with their arguments.
   */
  noise: { start: number; end: number }[];
}

export interface RawDiagnostic {
  severity: "warning" | "error" | "fatal";
  message: string;
  /** What to do about it, for a problem that is not one of the code. */
  suggestion?: string;
  /** The `RawFile.path` of a configured file, or an absolute path. Null, with line 0, for problems with no place. */
  file: string | null;
  line: number;
  column: number;
}

/** A cursor kind that the reader met but deliberately or accidentally did not turn into a declaration. */
export interface UnhandledKind {
  kind: string;
  file: string;
  line: number;
  column: number;
}

export interface RawProgram {
  files: RawFile[];
  /** In order of file, then position. */
  decls: RawDecl[];
  diagnostics: RawDiagnostic[];
  unhandled: UnhandledKind[];
  /** In order of file, then position. */
  usings: RawUsing[];
  /**
   * Absolute paths of the files that the headers include, and of the places where a missing one was looked for.
   * What only system headers include is left out. For noticing changes; the model has nothing of it.
   */
  includes: string[];
}
