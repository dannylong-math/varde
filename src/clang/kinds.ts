/**
 * What the reader does with each kind of declaration, under the names that libclang gives them. A kind that is
 * in neither table ends up in `RawProgram.unhandled`, so that it can't disappear unnoticed.
 */
import type { SymbolKind } from "../core/raw.ts";

/** Kinds that become a `RawDecl`. */
export const HANDLED: Readonly<Record<string, SymbolKind>> = {
  Namespace: "namespace",
  ClassDecl: "class",
  StructDecl: "struct",
  UnionDecl: "union",
  ConceptDecl: "concept",
  FunctionDecl: "function",
  CXXMethod: "method",
  CXXConstructor: "constructor",
  CXXDestructor: "destructor",
  CXXConversion: "conversion",
  VarDecl: "variable",
  FieldDecl: "field",
  TypedefDecl: "type-alias",
  TypeAliasDecl: "type-alias",
  TypeAliasTemplateDecl: "type-alias",
  EnumDecl: "enum",
  EnumConstantDecl: "enumerator",
  "macro definition": "macro",
};

/** Templates have one kind for functions and one for classes; the kind without the template header decides. */
export const TEMPLATES: ReadonlySet<string> = new Set([
  "FunctionTemplate",
  "ClassTemplate",
  "ClassTemplatePartialSpecialization",
]);

/** Kinds with declarations inside them that belong to the scope around them. */
export const TRANSPARENT: ReadonlySet<string> = new Set(["LinkageSpec", "FriendDecl"]);

/** Kinds that don't become a `RawDecl`, and why. */
export const IGNORED: Readonly<Record<string, string>> = {
  TemplateTypeParameter: "Part of the template that it belongs to",
  NonTypeTemplateParameter: "Part of the template that it belongs to",
  TemplateTemplateParameter: "Part of the template that it belongs to",
  ParmDecl: "Part of a function type, such as the one in `A<int(int)>`",
  CXXAccessSpecifier: "Recorded as the access of the members after it",
  // In a class it can make a member public, so there it is reported, unless it is private.
  UsingDeclaration: "Gives another name to something that is declared elsewhere",
  UsingDirective: "Declares nothing; it only changes how names are looked up",
  NamespaceAlias: "Gives another name to a namespace that is declared elsewhere",
  StaticAssert: "Checks something and declares nothing",
  "inclusion directive": "Included headers are read when they are configured",
  "macro expansion": "The use of a macro; the names in it are linked",
};

/** Statements that libclang gives no kind of their own, and shows as `UnexposedDecl`, by their first token. */
export const IGNORED_STATEMENTS: ReadonlyMap<string, string> = new Map([
  [";", "Empty"],
  ["asm", "Assembly, which declares nothing"],
]);
