/** What each name in the configured headers refers to, as far as Clang tells. */
import type { Cursor, Location, LocationMode, TranslationUnit } from "./ffi.ts";
import { Lexemes } from "./lexer.ts";
import type { Source } from "./source.ts";
import { Parser } from "./syntax.ts";

/** Something that a name refers to. */
export interface Target {
  usr: string;
  /** Where its name is, if that is in a configured header; see `placeOf`. */
  place: string | null;
}

export interface Reference {
  /** Null for parameters and template parameters. */
  target: Target | null;
  /** A variable or value parameter, so that `<` after it means "less than". */
  isValue: boolean;
}

export interface MacroUse {
  target: Target;
  /** Whether it stands for attributes or specifiers only. */
  isSpecifier: () => boolean;
  isTemplate: () => boolean;
  /** Whether a new declaration starts after it. */
  isBoundary: () => boolean;
  /** Whether it opens a block that is closed after it. */
  isOpening: () => boolean;
  isBody: () => boolean;
  /** See `bodiesIn`. */
  bodies: (depth: number) => "all" | "last" | "none";
  /** Whether it is `RawFile.noise`: on its own, or with its arguments. */
  isNothing: () => boolean;
  isPragma: () => boolean;
  /** Whether it has parameters. */
  isFunctionLike: () => boolean;
}

export type ParameterKind = "function" | "type" | "value" | "template";

/** Everything known about one configured header. All positions are UTF-16 indexes. */
export class HeaderFacts {
  readonly source: Source;
  /** The path that Clang knows the file by. */
  readonly clangPath: string;
  readonly references = new Map<number, Reference>();
  readonly macros = new Map<number, MacroUse>();
  /** Parameters, by the position of their name. Clang places unnamed ones at the next `,`, `=`, `)` or `>`. */
  readonly parameters = new Map<number, { kind: ParameterKind; name: string }>();
  /** Names of variables, fields, functions and typedefs, where they are declared. */
  readonly declarators = new Set<number>();
  /** The tokens that a new declaration starts after: macros that whole declarations come out of, and `:` after `public`. */
  readonly boundaries = new Set<number>();
  tokens = new Lexemes([]);
  readonly parser: () => Parser;

  constructor(source: Source, clangPath: string) {
    this.source = source;
    this.clangPath = clangPath;
    // Undefined outside the file, where there is nothing to find.
    const start = (i: number): number => this.tokens.list[i]?.start as number;
    const names = {
      isValue: (i: number) => this.references.get(start(i))?.isValue ?? false,
      isParameter: (i: number) => this.references.get(start(i))?.target === null,
      isKnown: (i: number) => this.references.has(start(i)),
      isMacro: (i: number) => this.macros.has(start(i)),
      isSpecifierMacro: (i: number) => this.macros.get(start(i))?.isSpecifier() ?? false,
      isBodyMacro: (i: number) => this.macros.get(start(i))?.isBody() ?? false,
      isTemplateMacro: (i: number) => this.macros.get(start(i))?.isTemplate() ?? false,
      isParameterName: (i: number) => this.parameters.get(start(i))?.name === this.tokens.text(i),
      isDeclarator: (i: number) => this.declarators.has(start(i)),
    };
    // Not kept, because the parser remembers how it read `<`, and that can change when more names are known.
    this.parser = () => new Parser(this.tokens, names);
  }
}

export const placeOf = (facts: HeaderFacts, index: number): string => `${facts.source.path}:${index}`;

/** Finds the configured header and the position in it for a location; null when it is elsewhere. */
export type Locate = (location: Location) => { facts: HeaderFacts; index: number } | null;

const PARAMETER_KINDS: Readonly<Record<string, ParameterKind>> = {
  ParmDecl: "function",
  TemplateTypeParameter: "type",
  NonTypeTemplateParameter: "value",
  TemplateTemplateParameter: "template",
};
/** Kinds whose own parameters are not those of the declaration around them. */
const NESTED = new Set(["ParmDecl", "TemplateTemplateParameter", "NonTypeTemplateParameter", "RequiresExpr", "LambdaExpr"]);
const REFERENCES = new Set([
  "TypeRef", "TemplateRef", "NamespaceRef", "MemberRef", "VariableRef", "OverloadedDeclRef", "DeclRefExpr", "MemberRefExpr",
]);
/** For these, libclang sometimes gives the place of an operator or of the whole expression. */
const EXPRESSIONS = new Set(["DeclRefExpr", "MemberRefExpr"]);
const VALUES = new Set(["VarDecl", "FieldDecl", "EnumConstantDecl", "ParmDecl", "NonTypeTemplateParameter"]);
const BODIES = new Set(["CompoundStmt", "CXXTryStmt"]);

export const isParameterKind = (kind: string): boolean => kind in PARAMETER_KINDS;

/** Records what the names in a declaration refer to, leaving out function bodies and what `skip` says. */
export function collectReferences(
  unit: TranslationUnit,
  locate: Locate,
  parent: Cursor,
  skip: (kind: string) => boolean = () => false,
): void {
  const isNested = NESTED.has(unit.kind(parent));
  for (const cursor of unit.children(parent)) {
    const kind = unit.kind(cursor);
    // The body of a lambda is part of an initialiser or default value.
    if ((BODIES.has(kind) && unit.kind(parent) !== "LambdaExpr") || skip(kind)) continue;
    const found = locate(unit.location(cursor));
    if (found) record(unit, locate, cursor, kind, found, isNested);
    collectReferences(unit, locate, cursor);
  }
}

function record(
  unit: TranslationUnit,
  locate: Locate,
  cursor: Cursor,
  kind: string,
  { facts, index }: { facts: HeaderFacts; index: number },
  isNested: boolean,
): void {
  const parameter = PARAMETER_KINDS[kind];
  if (parameter) {
    const name = unit.spelling(cursor);
    if (!isNested) facts.parameters.set(index, { kind: parameter, name });
    if (name) facts.references.set(index, { target: null, isValue: VALUES.has(kind) });
    return;
  }
  if (!REFERENCES.has(kind) || facts.references.has(index)) return;
  // A variable template with dependent arguments refers to an `OverloadedDeclRef`.
  const direct = kind === "OverloadedDeclRef" ? cursor : unit.referenced(cursor);
  const referenced = direct && unit.kind(direct) === "OverloadedDeclRef" ? onlyOverload(unit, direct) : direct;
  if (!referenced) return;
  if (EXPRESSIONS.has(kind) && !facts.source.text.startsWith(unit.spelling(referenced), index)) return;
  const referencedKind = unit.kind(referenced);
  facts.references.set(index, {
    target: isParameterKind(referencedKind) ? null : targetOf(unit, locate, referenced),
    isValue: VALUES.has(referencedKind),
  });
}

/** Clang couldn't choose yet, so only a single candidate is certain. */
function onlyOverload(unit: TranslationUnit, cursor: Cursor): Cursor | null {
  const [first, second] = unit.overloads(cursor);
  return first && !second ? first : null;
}

/** Where the name of a declaration is. */
export function nameLocation(unit: TranslationUnit, cursor: Cursor, mode?: LocationMode): Location {
  // For an alias template, libclang gives the place of `using`.
  const alias =
    unit.kind(cursor) === "TypeAliasTemplateDecl" && unit.children(cursor).find((child) => unit.kind(child) === "TypeAliasDecl");
  return unit.location(alias || cursor, mode);
}

export function targetOf(unit: TranslationUnit, locate: Locate, cursor: Cursor): Target {
  if (unit.kind(cursor) === "NamespaceAlias") {
    // The last name in `namespace a = b::c;`.
    const name = unit.children(cursor).findLast((child) => unit.kind(child) === "NamespaceRef") as Cursor;
    return targetOf(unit, locate, unit.referenced(name) as Cursor);
  }
  const found = locate(nameLocation(unit, cursor));
  return { usr: unit.usr(cursor), place: found && placeOf(found.facts, found.index) };
}
