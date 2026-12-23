/** Turns one parsed translation unit into declarations. */
import { createHash } from "node:crypto";
import type { Param, RawDecl, RawUsing, SourceRange, SymbolKind, TemplateParam, Token, UnhandledKind } from "../core/raw.ts";
import type { ClangToken, Cursor, Libclang, TranslationUnit, Type } from "./ffi.ts";
import { HANDLED, IGNORED, IGNORED_STATEMENTS, TEMPLATES, TRANSPARENT } from "./kinds.ts";
import { lex } from "./lexer.ts";
import type { Span } from "./lexer.ts";
import { Probes } from "./probe.ts";
import { collectReferences, isParameterKind, nameLocation, placeOf, targetOf } from "./references.ts";
import type { HeaderFacts, Locate, Target } from "./references.ts";
import { bodiesIn, isBodyText, isBoundaryText, isNothingText, isOpeningText, isPragmaText, isSpecifierText, isTemplateText } from "./syntax.ts";
import type { Fragment, ParamShape, Range, Shape } from "./syntax.ts";

export interface UnitRequest {
  library: Libclang;
  args: readonly string[];
  /** The file that includes the headers. It exists only in memory. */
  main: string;
  unsaved: Readonly<Record<string, string>>;
  /** The headers that `main` includes. */
  included: readonly HeaderFacts[];
  /** The configured header with this name, as Clang writes it; null for other files. */
  header: (clangPath: string) => HeaderFacts | null;
  /** Whether Clang has read the bodies of functions. */
  hasBodies: boolean;
}

/** What `main` declares last. */
export const LAST = "varde_last";

export interface UnitResult {
  decls: RawDecl[];
  usings: RawUsing[];
  unhandled: UnhandledKind[];
  /** By path. */
  skipped: Map<string, Span[]>;
  /** By path. See `RawFile`. */
  noise: Map<string, Span[]>;
  /** Paths of the headers that were read more than once, because they have no include guard. */
  repeated: Set<string>;
  /** What the code includes, apart from the system's own headers. */
  includes: Inclusion[];
}

export interface Inclusion {
  /** The file with the directive. Null for `-include` among the arguments. */
  from: string | null;
  /** As it is written, without quotes. */
  name: string;
  /** Null when Clang did not find it. */
  path: string | null;
}

/** A declaration that libclang listed. */
interface Entry {
  cursor: Cursor;
  /** libclang's name for the kind. */
  kind: string;
  facts: HeaderFacts;
  /** Where the name is. */
  index: number;
  /** Where the macro is used that it comes from; the same as `index` when there is none. */
  expansion: number;
  isFriend: boolean;
  /** Whether the same use of a macro declares something more after it. */
  isFollowed: boolean;
}

interface Found extends Entry {
  symbol: SymbolKind;
  /** Token of the name, or null when it has none in the file. */
  name: number | null;
  shape: Shape;
}

const TAGS: ReadonlySet<SymbolKind> = new Set(["class", "struct", "union", "enum"]);
const FUNCTIONS: ReadonlySet<SymbolKind> = new Set([
  "function", "method", "constructor", "destructor", "conversion", "deduction-guide",
]);
/** Kinds of cursors that can be declared without being defined. */
const DEFINABLE = new Set([
  "FunctionDecl", "CXXMethod", "CXXConstructor", "CXXDestructor", "CXXConversion", "FunctionTemplate",
  "ClassDecl", "StructDecl", "UnionDecl", "EnumDecl", "ClassTemplate", "ClassTemplatePartialSpecialization",
  "VarDecl", "UnexposedDecl",
]);
/** Kinds of cursors that a template header can belong to. */
const OWN_HEADER = new Set([...TEMPLATES, "TypeAliasTemplateDecl", "ConceptDecl", "UnexposedDecl"]);
const DECLARATORS: ReadonlySet<SymbolKind> = new Set([...FUNCTIONS, "variable", "field", "type-alias"]);
const GUIDE = /^<deduction guide for (.*)>$/;

/** Null if this can't be known without the bodies of functions. */
export function readUnit(unit: TranslationUnit, request: UnitRequest): UnitResult | null {
  return new UnitReader(unit, request).read();
}

/** A name such as `A<int>::B<T>::` as `A::B::`. */
function withoutArguments(name: string): string {
  const shorter = name.replace(/\s*<[^<>]*>/g, "");
  return shorter === name ? name : withoutArguments(shorter);
}

class UnitReader {
  readonly #unit: TranslationUnit;
  readonly #request: UnitRequest;
  /** Those that are part of this unit. */
  readonly #headers: Set<HeaderFacts>;
  readonly #entries = new Map<string, Entry>();
  readonly #unhandled: UnhandledKind[] = [];
  /** Using declarations in classes, by their place and class. */
  readonly #usings = new Map<string, Pick<Entry, "cursor" | "facts" | "index" | "expansion">>();
  /** Declarations by the place of their name. Those out of one macro share a place. */
  readonly #places = new Map<string, Found[]>();
  readonly #ids = new Map<Found, { id: string; suffix: string }>();
  /** USR of the first `UnexposedDecl` at each place. */
  readonly #hidden = new Map<string, string>();
  /** The places and kinds of `#entries`. */
  readonly #spots = new Set<string>();
  /** The last definition of each macro. */
  /** By name, in the order of the code. */
  readonly #macroDefinitions = new Map<string, { cursor: Cursor; order: number }[]>();
  /** How often each USR was used for a macro, and the ids by place. */
  readonly #macroCounts = new Map<string, number>();
  readonly #macroIds = new Map<string, string>();
  /** By the place of the definition. Those of big libraries are asked for thousands of times. */
  readonly #macroTokens = new Map<string, readonly ClangToken[]>();
  /** Where a macro is used in a header that was read twice. */
  readonly #usedAgain = new Set<string>();
  readonly #repeated = new Set<string>();

  constructor(unit: TranslationUnit, request: UnitRequest) {
    this.#unit = unit;
    this.#request = request;
    this.#headers = new Set(request.included);
  }

  read(): UnitResult | null {
    const unit = this.#unit;
    const top = unit.children(unit.root());
    // While it skips a body without its `}`, Clang goes on to the end of the last header, and says nothing.
    if (!this.#request.hasBodies && unit.spelling(top.at(-1) as Cursor) !== LAST) return null;
    const definitions = top.filter((cursor) => unit.kind(cursor) === "macro definition");
    const macros = definitions.filter((cursor) => this.#locateCursor(cursor));
    top.forEach((cursor, order) => {
      const kind = unit.kind(cursor);
      if (kind === "macro definition") {
        const known = this.#macroDefinitions.get(unit.spelling(cursor)) ?? [];
        known.push({ cursor, order });
        this.#macroDefinitions.set(unit.spelling(cursor), known);
      } else if (kind === "macro expansion") this.#macroUse(cursor, order);
    });
    for (const cursor of top) this.#visit(cursor, false);

    const { skipped, noise } = this.#lexHeaders(macros);
    const found = [...this.#entries.values()].flatMap((entry) => this.#identify(entry) ?? []);
    for (const entry of found) {
      const { facts, index, symbol } = entry;
      if (DECLARATORS.has(symbol)) facts.declarators.add(index);
      // Seen from other declarations, as in `struct A {} a;`.
      if (!isGenerated(entry)) facts.references.set(index, { target: targetOf(unit, this.#locate, entry.cursor), isValue: false });
      collectReferences(unit, this.#locate, entry.cursor, (kind) => TAGS.has(symbol) && isDeclaration(kind));
      const place = placeOf(facts, index);
      this.#places.set(place, [...(this.#places.get(place) ?? []), entry]);
    }
    for (const { cursor } of this.#usings.values()) collectReferences(unit, this.#locate, cursor);
    found.forEach((entry, i) => {
      const next = found[i + 1];
      if (next?.facts === entry.facts && next.expansion === entry.expansion) entry.isFollowed = true;
    });
    if (!this.#parseShapes(found)) return null;
    // First, because declarations refer to them.
    const macroDecls = macros.map((cursor) => this.#macro(cursor));
    return {
      decls: [...found.map((entry) => this.#declaration(entry)), ...macroDecls],
      usings: [...this.#usings.values()].map((using) => this.#using(using)),
      unhandled: this.#unhandled,
      skipped,
      noise,
      repeated: this.#repeated,
      includes: top.filter((cursor) => unit.kind(cursor) === "inclusion directive" && !unit.isInSystemHeader(cursor)).map((cursor) => (
        { from: unit.location(cursor).file, name: unit.spelling(cursor), path: unit.includedFile(cursor) }
      )),
    };
  }

  // ---------------------------------------------------------------- finding declarations

  readonly #locate: Locate = ({ file, offset }) => {
    const facts = file === null ? null : this.#request.header(file);
    if (!facts) return null;
    this.#headers.add(facts);
    return { facts, index: facts.source.index(offset) };
  };

  #locateCursor(cursor: Cursor): ReturnType<Locate> {
    return this.#locate(nameLocation(this.#unit, cursor));
  }

  #macroUse(cursor: Cursor, order: number): void {
    const unit = this.#unit;
    const found = this.#locateCursor(cursor);
    const definition = found && unit.referenced(cursor);
    if (!definition) return;
    const { macros } = found.facts;
    // Clang doesn't list the macros in the text of another one, so this place was read before.
    if (macros.has(found.index)) this.#usedAgain.add(placeOf(found.facts, found.index));
    const texts = lazy(() => this.#expansion(definition, order));
    const isFunctionLike = lazy(() => this.#isFunctionLike(definition));
    macros.set(found.index, {
      target: targetOf(unit, this.#locate, definition),
      isSpecifier: lazy(() => isSpecifierText(texts())),
      isTemplate: lazy(() => isTemplateText(texts())),
      isBoundary: lazy(() => isBoundaryText(texts())),
      isOpening: lazy(() => isOpeningText(texts())),
      isBody: lazy(() => isBodyText(texts())),
      bodies: (depth) => bodiesIn(texts(), depth),
      isNothing: lazy(() => !isFunctionLike() && isNothingText(texts())),
      isPragma: lazy(() => isPragmaText(texts())),
      isFunctionLike,
    });
  }

  /**
   * The tokens that a macro stands for, with other macros in them replaced. What the arguments of those say is left out.
   * @param order Where it is used. Other macros mean what they mean there, and not where this one is defined.
   */
  #expansion(definition: Cursor, order: number, within: readonly string[] = []): string[] {
    const names = [...within, this.#unit.spelling(definition)];
    const texts = this.#replacement(definition);
    const result: string[] = [];
    for (let i = 0; i < texts.length; i++) {
      const text = texts[i] as string;
      const nested = names.includes(text) ? undefined : this.#macroDefinitions.get(text)?.findLast((one) => one.order < order)?.cursor;
      result.push(...(nested ? this.#expansion(nested, order, names) : [text]));
      if (!nested || !this.#isFunctionLike(nested) || texts[i + 1] !== "(") continue;
      let depth = 0;
      do {
        i++;
        depth += Number(texts[i] === "(") - Number(texts[i] === ")");
      } while (depth > 0 && i < texts.length);
    }
    return result;
  }

  /** The text of a macro's definition, from its name on. Null if it is not in a file. */
  #definitionTokens(definition: Cursor): readonly ClangToken[] | null {
    const { start } = this.#unit.extent(definition);
    if (start.file === null) return null;
    const place = `${start.file}:${start.offset}`;
    const tokens = this.#macroTokens.get(place) ?? this.#unit.tokensOf(definition);
    this.#macroTokens.set(place, tokens);
    return tokens;
  }

  /** Whether a macro has parameters. Clang itself says no for one that `#undef` removes later. */
  #isFunctionLike(definition: Cursor): boolean {
    const tokens = this.#definitionTokens(definition);
    if (tokens === null) return this.#unit.is(definition, "functionLikeMacro");
    const [name, next] = tokens;
    return next?.text === "(" && next.start === name?.end;
  }

  /** The tokens in the definition of a macro. */
  #replacement(definition: Cursor): string[] {
    const unit = this.#unit;
    const tokens = this.#definitionTokens(definition);
    if (tokens === null) {
      // From the command line, as `-DNAME=text` or `-D NAME=text`, or built in.
      // The name can have parameters: `NAME(x)=text`.
      const name = unit.spelling(definition);
      const texts = this.#request.args.flatMap((arg) => {
        const [, defined, text] = /^(?:-D)?(\w+)(?:\([^)]*\))?=(.*)$/s.exec(arg) ?? [];
        return defined === name ? [text as string] : [];
      });
      return (texts.at(-1) ?? "1").split(/(\W)/).filter((text) => text.trim() !== "");
    }
    // Clang counts a line break before a bracket as part of it.
    const texts = tokens.map(({ text }) => text.replace(/^(\\\r?\n)+/, ""));
    return texts.slice(this.#isFunctionLike(definition) ? texts.indexOf(")") + 1 : 1);
  }

  /** Collects the declarations at and below a cursor. */
  #visit(cursor: Cursor, isFriend: boolean): void {
    const unit = this.#unit;
    const kind = unit.kind(cursor);
    const isContainer = kind === "Namespace" || TRANSPARENT.has(kind);
    const located = this.#locateCursor(cursor);
    if (!located) {
      // Other files may include a configured header inside a namespace.
      const { file } = unit.location(cursor);
      if (isContainer && file !== null && !unit.isInSystemHeader(cursor)) this.#visitChildren(cursor, false);
      return;
    }
    const { facts, index } = located;
    const expansion = facts.source.index(nameLocation(unit, cursor, "expansion").offset);
    if (kind !== "macro definition" && kind !== "macro expansion" && facts.macros.has(expansion)) facts.boundaries.add(expansion);
    if (kind === "CXXAccessSpecifier") facts.boundaries.add(facts.source.index(unit.extent(cursor).end.offset) - 1);
    if (kind === "UsingDeclaration" && this.#isInClass(cursor)) this.#usings.set(`${placeOf(facts, index)} ${unit.usr(cursor)}`, { cursor, facts, index, expansion });
    if (kind in IGNORED || kind === "macro definition" || unit.isPart(cursor)) return;
    if (TRANSPARENT.has(kind)) {
      this.#visitChildren(cursor, kind === "FriendDecl");
      return;
    }
    const place = placeOf(facts, index);
    if (kind === "UnexposedDecl" && index === expansion) {
      // Using a variable template makes libclang list each version of it as well, at the same place.
      const usr = unit.usr(cursor);
      if (this.#hidden.get(place) !== undefined && this.#hidden.get(place) !== usr && !(facts.macros.has(index) && this.#isVariableTemplate(cursor))) return;
      this.#hidden.set(place, usr);
    }
    // Without the USR, because Clang takes the name away from something that it has seen before and can't have twice.
    const spot = `${place} ${kind}`;
    // One use of a macro can declare the same name in two classes, at the same place.
    if (index === expansion && (!facts.macros.has(index) || this.#usedAgain.has(place)) && kind !== "UnexposedDecl" && this.#spots.has(spot)) this.#repeated.add(facts.source.path);
    this.#spots.add(spot);
    // With it, because a header can be included in two namespaces.
    const key = `${spot} ${unit.usr(cursor)}`;
    const known = this.#entries.get(key);
    if (known) {
      // A macro can declare a function and then define it, at one place.
      if (!this.#usedAgain.has(placeOf(facts, expansion))) known.isFollowed = true;
      return;
    }
    this.#entries.set(key, { cursor, kind, facts, index, expansion, isFriend, isFollowed: false });
    if (isContainer || ["class", "struct", "union", "enum"].includes(this.#symbolKind(cursor, kind) ?? "")) {
      this.#visitChildren(cursor, false);
    }
  }

  /** For an `UnexposedDecl` out of a macro, where there is no `template` to see. Other kinds have a type or no name. */
  #isVariableTemplate(cursor: Cursor): boolean {
    const unit = this.#unit;
    return unit.spelling(cursor) !== "" && (unit.type(cursor) === null || this.#isPartialVariable(cursor));
  }

  /** Whether it is a partial specialisation of a variable template, which libclang tells only here. */
  #isPartialVariable(cursor: Cursor): boolean {
    return this.#unit.usr(cursor).includes("@VP>");
  }

  #addUnhandled(kind: string, { facts: { source }, index }: Pick<Entry, "facts" | "index">): void {
    const { file, line, column } = source.range(index, index);
    this.#unhandled.push({ kind, file, line, column });
  }

  #isInClass(cursor: Cursor): boolean {
    const scope = this.#scope(cursor);
    return scope !== null && this.#unit.kind(scope) !== "Namespace";
  }

  #visitChildren(cursor: Cursor, isFriend: boolean): void {
    for (const child of this.#unit.children(cursor)) this.#visit(child, isFriend);
  }

  /** Null for kinds that need a closer look. */
  #symbolKind(cursor: Cursor, kind: string): SymbolKind | null {
    return HANDLED[TEMPLATES.has(kind) ? (this.#unit.templateKind(cursor) as string) : kind] ?? null;
  }

  /** Reads the tokens of all headers. */
  #lexHeaders(macros: readonly Cursor[]): Pick<UnitResult, "skipped" | "noise"> {
    const unit = this.#unit;
    const used = new Map<HeaderFacts, number[]>();
    const add = (facts: HeaderFacts, index: number): unknown => used.set(facts, [...(used.get(facts) ?? []), index]);
    for (const { facts, index } of this.#entries.values()) add(facts, index);
    for (const cursor of macros) {
      const { facts, index } = this.#locateCursor(cursor) as { facts: HeaderFacts; index: number };
      add(facts, index);
    }
    const skipped = new Map<string, Span[]>();
    const noise = new Map<string, Span[]>();
    const ranges = unit.skippedRanges();
    for (const facts of this.#headers) {
      const { source, clangPath } = facts;
      const spans = (ranges.get(clangPath) ?? [])
        .map(({ start, end }) => ({ start: source.index(start), end: source.index(end) }))
        // When a header is included again, its include guard skips everything that was read the first time.
        .filter(({ start, end }) => !(used.get(facts) ?? []).some((index) => start <= index && index < end));
      skipped.set(source.path, spans);
      const tokens = unit.tokens({ file: clangPath, start: 0, end: Buffer.byteLength(source.text) });
      const result = lex(tokens, source, spans, facts.macros);
      facts.tokens = result.lexemes;
      noise.set(source.path, result.noise);
    }
    return { skipped, noise };
  }

  /** Decides what a cursor declares; null if that is nothing new. */
  #identify(entry: Entry): Found | null {
    const unit = this.#unit;
    const { cursor, kind, facts, index } = entry;
    const { tokens } = facts;
    const spelling = unit.spelling(cursor);
    const { start } = unit.extent(cursor);
    const first = tokens.find(facts.source.index(start.offset));
    const template = tokens.text(first) === "extern" ? first + 1 : first;
    // `template class A<int>;` and `using enum E;` have the kind of what they refer to.
    if (tokens.text(template) === "template" && tokens.text(template + 1) !== "<") return null;
    // Out of a macro, only the missing type tells.
    if (kind === "EnumDecl" && (tokens.text(first) === "using" || unit.type(cursor) === null)) {
      if (this.#isInClass(cursor)) this.#usings.set(`${placeOf(facts, index)} ${unit.usr(cursor)}`, entry);
      return null;
    }
    let symbol = this.#symbolKind(cursor, kind);
    // `friend class ::a::B;` can only name what is declared elsewhere. In templates, Clang looks for that too late.
    if (entry.isFriend && symbol !== null && TAGS.has(symbol) && tokens.text(tokens.find(index) - 1) === "::") return null;
    if (symbol === null) {
      if (IGNORED_STATEMENTS.has(tokens.text(first))) return null;
      if (GUIDE.test(spelling)) symbol = "deduction-guide";
      else if (kind === "UnexposedDecl" && (tokens.text(template) === "template" || (isGenerated(entry) && this.#isVariableTemplate(cursor)))) symbol = "variable";
      else {
        this.#addUnhandled(kind, entry);
        return null;
      }
    }
    if (symbol === "variable" && this.#isInClass(cursor)) symbol = "field";
    // Unnamed bit-fields are padding, which C++ doesn't count as members.
    if (symbol === "field" && this.#nameOf(cursor) === "") return null;
    const token = tokens.find(index);
    const isNamed = !TAGS.has(symbol) && symbol !== "namespace" ? true : tokens.list[token]?.kind === "identifier";
    return { ...entry, symbol, name: isNamed ? token : null, shape: undefined as unknown as Shape };
  }

  // ---------------------------------------------------------------- parts of declarations

  /** False if the bodies of functions are needed for that. */
  #parseShapes(found: readonly Found[]): boolean {
    const probes = new Probes(this.#request.args);
    const parsers = new Map([...this.#headers].map((facts) => [facts, facts.parser()]));
    for (const entry of found) {
      entry.shape = this.#shape(entry, parsers);
      if (!isGenerated(entry)) probes.add(entry.facts, entry.shape, [...entry.shape.fragments, ...this.#hiddenTemplate(entry)], TAGS.has(entry.symbol));
    }
    const { library, args, main, unsaved, hasBodies } = this.#request;
    if (!hasBodies && found.some((entry) => this.#isOpen(entry))) return false;
    if (!probes.run(library, args, unsaved, main, this.#locate)) return true;
    const again = new Map([...this.#headers].map((facts) => [facts, facts.parser()]));
    for (const entry of found) entry.shape = this.#shape(entry, again);
    return true;
  }

  /** Whether it is a function with a body whose end the file doesn't show: a bracket is missing, or comes out of a macro. */
  #isOpen(entry: Found): boolean {
    const { symbol, facts, shape, expansion } = entry;
    if (!FUNCTIONS.has(symbol)) return false;
    return facts.tokens.text(shape.range[1] - 1) === "{" || (isGenerated(entry) && facts.macros.get(expansion)?.isOpening() === true);
  }

  /** Whether it is a function with a body in the text of a macro that it comes out of. */
  #hasHiddenBody(entry: Found): boolean {
    const { symbol, facts, expansion } = entry;
    if (!isGenerated(entry) || !FUNCTIONS.has(symbol)) return false;
    const around = ({ cursor }: Found): Found | null => {
      const parent = this.#unit.lexicalParent(cursor);
      return parent && this.#at(parent);
    };
    let depth = 0;
    for (let scope = around(entry); scope?.facts === facts && scope.expansion === expansion; scope = around(scope)) depth++;
    const bodies = facts.macros.get(expansion)?.bodies(depth);
    return bodies === "all" || (bodies === "last" && !entry.isFollowed);
  }

  /** libclang shows nothing of a variable template. */
  #hiddenTemplate({ kind, shape, facts }: Found): Fragment[] {
    const [, end] = shape.range;
    if (kind !== "UnexposedDecl" || shape.templateParams.length === 0 || shape.specializationArgs) return [];
    const isTerminated = facts.tokens.text(end - 1) === ";";
    return [{ kind: "variable", range: [shape.bodyStart, isTerminated ? end - 1 : end] }];
  }

  #shape(entry: Found, parsers: ReadonlyMap<HeaderFacts, ReturnType<HeaderFacts["parser"]>>): Shape {
    const shape = this.#parse(entry, parsers);
    if (!OWN_HEADER.has(entry.kind)) {
      // `template <class T> void A<T>::f()` is not a template itself; the header belongs to `A`.
      shape.templateParams = [];
      shape.constraints = shape.constraints.filter(([start]) => start >= shape.bodyStart);
    }
    return shape;
  }

  #parse(entry: Found, parsers: ReadonlyMap<HeaderFacts, ReturnType<HeaderFacts["parser"]>>): Shape {
    const { cursor, symbol, facts, index, name } = entry;
    const { tokens, source } = facts;
    const parser = parsers.get(facts) as ReturnType<HeaderFacts["parser"]>;
    const token = tokens.find(index);
    // In libclang 18, the range can be empty.
    const extents = [this.#unit.extent(cursor)].filter(({ start, end }) => start.offset < end.offset);
    const first = Math.min(token, ...extents.map(({ start }) => tokens.find(source.index(start.offset))));
    const isBoundary = (i: number): boolean => {
      const at = tokens.list[i]?.start as number;
      return facts.boundaries.has(at) || (facts.macros.get(at)?.isBoundary() ?? false);
    };
    // A nested template that is defined outside has one more header for each template around it.
    const isTag = TAGS.has(symbol) && !(tokens.text(first) === "template" && tokens.text(token - 1) === "::");
    const start = symbol === "enumerator" ? first : isTag ? parser.tagStart(first) : parser.statementStart(first, isBoundary);
    if (isGenerated(entry)) {
      const macro = tokens.find(entry.expansion);
      const last = Math.max(0, ...extents.map(({ end }) => tokens.find(source.index(end.offset) - 1) + 1));
      // What stands before a namespace is another macro, and not about it.
      const isNamespace = symbol === "namespace";
      return parser.generated(isNamespace ? macro : Math.min(start, macro), macro, last, isNamespace, FUNCTIONS.has(symbol) && !entry.isFollowed);
    }
    if (symbol === "namespace") return parser.namespace(start, name);
    if (TAGS.has(symbol)) return parser.tag(start, name, symbol === "enum");
    if (symbol === "concept") return parser.concept(start, token);
    if (symbol === "enumerator") return parser.enumerator(token);
    if (FUNCTIONS.has(symbol)) return parser.function(start, token);
    if (symbol === "type-alias" && entry.kind !== "TypedefDecl") return parser.alias(start, token);
    return parser.variable(start, token);
  }

  // ---------------------------------------------------------------- identity

  /** The declaration that a cursor stands for. */
  #at(cursor: Cursor): Found | null {
    const located = this.#locateCursor(cursor);
    const usr = this.#unit.usr(cursor);
    const all = located ? (this.#places.get(placeOf(located.facts, located.index)) ?? []) : [];
    return all.find((entry) => this.#unit.usr(entry.cursor) === usr) ?? null;
  }

  #identity(entry: Found): { id: string; suffix: string } {
    let identity = this.#ids.get(entry);
    if (!identity) {
      const unit = this.#unit;
      // Redeclarations may be written differently, so the first one decides.
      const canonical = unit.canonical(entry.cursor);
      const first = (canonical && this.#at(canonical)) ?? entry;
      // Friends in two specialisations of a class can differ only in what those require.
      const parent = first.isFriend ? unit.lexicalParent(first.cursor) : unit.semanticParent(entry.cursor);
      const enclosing = parent && this.#at(parent);
      const suffix = (enclosing ? this.#identity(enclosing).suffix : "") + this.#distinction(first);
      identity = { id: unit.usr(entry.cursor) + suffix, suffix };
      this.#ids.set(entry, identity);
    }
    return identity;
  }

  /**
   * Clang gives the same USR to overloads and partial specialisations that differ only in their constraints, to
   * conversions to different instances of one template, and to all anonymous unions in one class. This tells them apart.
   */
  #distinction({ symbol, facts, shape, name }: Found): string {
    const { parser, tokens } = { parser: facts.parser(), tokens: facts.tokens };
    const texts: string[] = [];
    if (TAGS.has(symbol) && name === null && symbol !== "enum") texts.push(parser.join(shape.range));
    if (FUNCTIONS.has(symbol) || shape.specializationArgs) {
      const isConstrained = ({ type }: ParamShape): boolean =>
        type.some((i) => tokens.text(i) === "auto") && type.some((i) => tokens.at(i).kind === "identifier");
      const isConcept = (param: ParamShape): boolean =>
        this.#parameterKind(facts, param) === "type" && tokens.at(param.range[0]).kind !== "keyword";
      for (const param of shape.templateParams) if (isConcept(param) || isConstrained(param)) texts.push(textOf(facts, param.type));
      for (const param of shape.params) if (isConstrained(param)) texts.push(textOf(facts, param.type));
      const [start, end] = shape.name;
      const type = list([start + 1, end]);
      // The name of a conversion that comes out of a macro is that macro.
      if (symbol === "conversion" && type.some((i) => tokens.at(i).kind === "identifier")) texts.push(textOf(facts, type));
      texts.push(...shape.constraints.map((range) => parser.join(range)));
    }
    return texts.length === 0 ? "" : `~${createHash("sha256").update(texts.join("\n")).digest("hex").slice(0, 8)}`;
  }

  /** The id of what a name refers to. */
  #resolve({ usr, place }: Target): string {
    if (place === null) return usr;
    const macro = this.#macroIds.get(place);
    if (macro !== undefined) return macro;
    const all = this.#places.get(place) ?? [];
    const exact = all.find((entry) => this.#unit.usr(entry.cursor) === usr);
    // A member of `A<int>` is at the place of the member of `A` that it is made from.
    const entry = exact ?? (all.length === 1 ? all[0] : undefined);
    return entry ? this.#identity(entry).id : usr;
  }

  #idOf(cursor: Cursor): string {
    return this.#resolve(targetOf(this.#unit, this.#locate, cursor));
  }

  /** The enclosing class, enum or namespace; null in the global scope. */
  #scope(cursor: Cursor): Cursor | null {
    let parent = this.#unit.semanticParent(cursor);
    while (parent && this.#unit.kind(parent) === "LinkageSpec") parent = this.#unit.semanticParent(parent);
    return parent && this.#unit.kind(parent) !== "TranslationUnit" ? parent : null;
  }

  /** Without anonymous scopes. */
  #qualifiedName(cursor: Cursor, name: string): string {
    const names = [name];
    for (let scope = this.#scope(cursor); scope; scope = this.#scope(scope)) names.unshift(this.#nameOf(scope));
    return names.filter((text) => text !== "").join("::");
  }

  /** The arguments of a specialisation that comes out of a macro, as Clang writes them. */
  #hiddenArgs({ cursor, symbol }: Found): string | null {
    if (!TAGS.has(symbol) || !this.#unit.specializedTemplate(cursor)) return null;
    return /<.*>$/s.exec(this.#unit.displayName(cursor))?.[0] ?? null;
  }

  /** Newer versions describe what has no name, as in `(anonymous union at a.hpp:1:2)`. */
  #nameOf(cursor: Cursor): string {
    const spelling = this.#unit.spelling(cursor);
    return spelling.startsWith("(") ? "" : spelling;
  }

  #declaredName(entry: Found): string {
    const { cursor, symbol, facts, shape } = entry;
    if (symbol === "constructor" || symbol === "destructor") {
      // Clang writes the constructor of a template as `A<T>`.
      const name = this.#nameOf(this.#unit.semanticParent(cursor) as Cursor);
      return symbol === "constructor" ? name : `~${name}`;
    }
    if (symbol === "conversion" && !isGenerated(entry)) return facts.parser().join(shape.name);
    const name = this.#nameOf(cursor);
    return GUIDE.exec(name)?.[1] ?? name;
  }

  // ---------------------------------------------------------------- output

  #declaration(entry: Found): RawDecl {
    const unit = this.#unit;
    const { cursor, symbol, facts, shape } = entry;
    const name = this.#declaredName(entry);
    const scope = this.#scope(cursor);
    const { id } = this.#identity(entry);
    // What comes out of a macro has no name in the file.
    const own = entry.name !== null && !isGenerated(entry) && { id, range: symbol === "conversion" ? ([shape.name[0], shape.name[0] + 1] as const) : shape.name };
    const emit = (tokens: readonly number[]): Token[] => this.#emit(facts, tokens);
    // In `namespace a::inline b::c`, only `b` is inline.
    const attributes = symbol !== "namespace" ? shape.attributes
      : [...(unit.is(cursor, "inlineNamespace") ? ["inline"] : []), ...shape.attributes.filter((one) => one !== "inline")];
    return {
      id,
      kind: symbol,
      name,
      specializationArgs: shape.specializationArgs ? facts.parser().join(shape.specializationArgs) : this.#hiddenArgs(entry),
      qualifiedName: this.#qualifiedName(cursor, name),
      parent: scope && this.#idOf(scope),
      access: entry.isFriend ? "public" : this.#access(cursor),
      range: this.#range(facts, shape.range),
      nameRange: this.#range(facts, shape.name),
      isDefinition:
        symbol === "deduction-guide" ||
        !DEFINABLE.has(entry.kind) ||
        unit.is(cursor, "definition") ||
        shape.hasBody ||
        this.#hasHiddenBody(entry) ||
        // Clang doesn't count these, but C++ does.
        shape.attributes.some((attribute) => /^= (default|delete)/.test(attribute)),
      signature: this.#emit(facts, shape.signature, own),
      templateParams: this.#templateParams(entry),
      constraints: shape.constraints.map((range) => emit(list(range))),
      params: this.#params(entry),
      returnType: this.#returnType(entry),
      type: this.#type(entry),
      attributes,
      qualifiers: this.#qualifiers(entry),
      bases: this.#bases(entry),
      requirements: shape.requirements.map(({ tokens, range }) => ({ tokens: emit(list(tokens)), range: this.#range(facts, range) })),
      specializationOf: this.#primary(entry),
      isFriend: entry.isFriend,
      isAnonymous: name === "",
      ...this.#value(entry),
    };
  }

  #value({ cursor, symbol, facts, shape }: Found): Pick<RawDecl, "value"> {
    if (symbol !== "enumerator" || shape.signature.some((i) => facts.tokens.text(i) === "=")) return {};
    for (let scope = this.#scope(cursor); scope; scope = this.#scope(scope)) if (TEMPLATES.has(this.#unit.kind(scope))) return {};
    return { value: String(this.#unit.enumValue(cursor)) };
  }

  /** Clang doesn't tell for partial specialisations, which can be used where their template can. */
  #access(cursor: Cursor): RawDecl["access"] {
    const template = this.#unit.specializedTemplate(cursor);
    return this.#unit.access(cursor) ?? (template && this.#unit.access(template)) ?? "public";
  }

  /** The template that a specialisation belongs to. */
  #primary({ cursor, shape, kind }: Found): string | null {
    const unit = this.#unit;
    const template = unit.specializedTemplate(cursor);
    if (template) return this.#idOf(template);
    // One that comes out of a macro has no arguments in the file.
    const isSpecial = (of: Pick<Found, "cursor" | "shape">): boolean => of.shape.specializationArgs !== null || this.#isPartialVariable(of.cursor);
    if (kind !== "UnexposedDecl" || !isSpecial({ cursor, shape })) return null;
    // libclang doesn't tell for variable templates, so look for one with the same name in the same scope.
    const key = (of: Cursor): string => `${unit.usr(this.#scope(of) ?? unit.root())} ${unit.spelling(of)}`;
    const primary = [...this.#places.values()]
      .flat()
      .find((other) => other.kind === kind && !isSpecial(other) && key(other.cursor) === key(cursor));
    return primary ? this.#identity(primary).id : null;
  }

  #params(entry: Found): Param[] {
    const { cursor, facts, shape, symbol } = entry;
    if (!FUNCTIONS.has(symbol)) return [];
    const unit = this.#unit;
    const { start, end } = this.#range(facts, shape.paramList ?? shape.name);
    // A return type can have parameters too, as in `int (*f(int))(int)`.
    const isOwn = (child: Cursor): boolean => {
      const index = facts.source.index(unit.location(child).offset);
      return !shape.paramList || (start < index && index < end);
    };
    const listed = unit.children(cursor).filter((child) => unit.kind(child) === "ParmDecl" && isOwn(child));
    const cursors = listed.length > 0 ? listed : unit.parameters(cursor);
    const written = shape.params.filter(({ type }) => textOf(facts, type) !== "...");
    if (written.length === cursors.length) {
      return shape.params.map((param) => ({
        name: param.name === null ? null : facts.tokens.text(param.name),
        type: this.#emit(facts, param.type),
        default: param.default && this.#emit(facts, list(param.default)),
        range: this.#range(facts, param.range),
      }));
    }
    // They come out of a macro or the typedef of a function, so only Clang knows them.
    return cursors.map((child) => ({
      name: unit.spelling(child) || null,
      type: this.#spellType(unit.type(child)) as Token[],
      default: null,
      range: this.#range(facts, shape.paramList ?? shape.name),
    }));
  }

  #templateParams({ facts, shape }: Found): TemplateParam[] {
    return shape.templateParams.map((param) => ({
      kind: this.#parameterKind(facts, param),
      name: param.name === null ? null : facts.tokens.text(param.name),
      introducer: this.#emit(facts, param.type),
      isPack: param.isPack,
      default: param.default && this.#emit(facts, list(param.default)),
      range: this.#range(facts, param.range),
    }));
  }

  #parameterKind(facts: HeaderFacts, { range: [start, end] }: ParamShape): TemplateParam["kind"] {
    const { tokens } = facts;
    if (tokens.text(start) === "template") return "template";
    // Unnamed ones are at the token after them.
    const all = list([start + 1, end + 1]).map((i) => facts.parameters.get(tokens.at(i).start)?.kind);
    return (all.find((kind) => kind !== undefined) as TemplateParam["kind"] | undefined) ?? "value";
  }

  #returnType(entry: Found): Token[] | null {
    if (!FUNCTIONS.has(entry.symbol)) return null;
    const { shape, facts, symbol, cursor } = entry;
    // Without brackets, it is declared with the typedef of a function.
    if (!isGenerated(entry) && shape.paramList) return shape.returnType && this.#emit(facts, shape.returnType);
    return symbol === "constructor" || symbol === "destructor" ? null : this.#spellType(this.#unit.resultType(cursor));
  }

  #qualifiers(entry: Found): string[] {
    const { shape, symbol, cursor } = entry;
    if (!isGenerated(entry) || !FUNCTIONS.has(symbol)) return shape.qualifiers;
    // The type is written as `int (int) const & noexcept` or `auto (int) const & -> int`.
    const [spelling] = this.#unit.typeSpelling(this.#unit.type(cursor) as Type).split(/ noexcept| -> /) as [string];
    return spelling.slice(spelling.lastIndexOf(")")).match(/const|volatile|&&?/g) ?? [];
  }

  #type(entry: Found): Token[] | null {
    const { shape, facts, symbol, cursor } = entry;
    if (!isGenerated(entry)) return shape.type && this.#emit(facts, shape.type);
    if (symbol === "type-alias") return this.#spellType(this.#unit.aliasedType(cursor));
    return symbol === "variable" || symbol === "field" ? this.#spellType(this.#unit.type(cursor)) : null;
  }

  #spellType(type: Type | null): Token[] | null {
    return type && [{ kind: "text", text: this.#unit.typeSpelling(type) }];
  }

  #bases({ cursor, facts, shape }: Found): RawDecl["bases"] {
    const unit = this.#unit;
    const cursors = unit.children(cursor).filter((child) => unit.kind(child) === "C++ base class specifier");
    return cursors.map((base, n) => {
      const written = shape.bases[n];
      return {
        access: unit.access(base) as RawDecl["access"],
        isVirtual: unit.is(base, "virtualBase"),
        type: written ? this.#emit(facts, list(written.type)) : this.#spellType(unit.type(base)) as Token[],
        target: this.#baseTarget(base),
      };
    });
  }

  #baseTarget(base: Cursor): string | null {
    const unit = this.#unit;
    const declaration = unit.typeDeclaration(unit.canonicalType(unit.type(base) as Type));
    if (!declaration || isParameterKind(unit.kind(declaration))) return null;
    // An explicit specialisation is a class of its own; `A<int>` otherwise stands for `A`.
    const own = this.#at(declaration);
    return own ? this.#identity(own).id : this.#idOf(unit.specializedTemplate(declaration) ?? declaration);
  }

  #using({ cursor, facts, index, expansion }: Pick<Entry, "cursor" | "facts" | "index" | "expansion">): RawUsing {
    const unit = this.#unit;
    const { tokens, source } = facts;
    const reference = unit.children(cursor).find((child) => unit.kind(child) === "OverloadedDeclRef");
    const overloads = reference ? unit.overloads(reference) : [];
    // Clang gives the members that every class has, such as `operator=`, the place of the class.
    const placeOfMember = (member: Cursor): string => JSON.stringify(unit.location(member));
    const members = overloads.filter((member) => placeOfMember(member) !== placeOfMember(unit.semanticParent(member) as Cursor));
    const common = { parent: this.#idOf(this.#scope(cursor) as Cursor), access: this.#access(cursor) };
    const isConstructor = overloads.some((member) => (unit.templateKind(member) ?? unit.kind(member)) === "CXXConstructor");
    const isEnum = unit.kind(cursor) === "EnumDecl";
    const targets = isConstructor ? [] : [...new Set(members.map((member) => this.#idOf(member)))];
    const at = tokens.find(expansion);
    if (index !== expansion || facts.macros.has(index)) {
      const name = unit.spelling(cursor);
      return { ...common, name, isConstructor, signature: [text(name)], targets, range: this.#range(facts, [at, at + 1]) };
    }
    const { start } = unit.extent(cursor);
    const first = tokens.find(source.index(start.offset));
    const endOf = (using: Cursor): number => tokens.find(source.index(unit.extent(using).end.offset) - 1) + 1;
    /** For Clang, `using T::x...;` ends before the dots. */
    const withDots = (end: number): number => (tokens.text(end) === "..." ? end + 1 : end);
    const last = withDots(endOf(cursor));
    // In `using A::a, A::b;`, both start at `using`.
    const before = [...this.#usings.values()].filter((other) => other.facts === facts && other.index < index && unit.extent(other.cursor).start.offset === start.offset);
    const from = Math.max(first + 1, ...before.map((other) => withDots(endOf(other.cursor)) + 1));
    const name = facts.parser().join([at, endOf(cursor)]);
    // Clang can't tell in a template, but C++ takes `A::A` for the constructors of whatever `A` is.
    const isTwice = !isEnum && reference === undefined && withoutArguments(facts.parser().join([from, at])).endsWith(`${name}::`);
    return {
      ...common, name, isConstructor: isConstructor || isTwice, targets,
      signature: [text("using "), ...this.#emit(facts, list([from, last]))].reduce((all: Token[], token) => (append(all, token), all), []),
      range: this.#range(facts, [before.length > 0 ? from : first, last + 1]),
    };
  }

  #macro(cursor: Cursor): RawDecl {
    const unit = this.#unit;
    const { facts, index } = this.#locateCursor(cursor) as { facts: HeaderFacts; index: number };
    const { source } = facts;
    const { end } = unit.extent(cursor);
    const name = unit.spelling(cursor);
    const usr = unit.usr(cursor);
    const count = (this.#macroCounts.get(usr) ?? 0) + 1;
    this.#macroCounts.set(usr, count);
    const id = count === 1 ? usr : `${usr}~${count}`;
    this.#macroIds.set(placeOf(facts, index), id);
    const tokens = (this.#definitionTokens(cursor) as readonly ClangToken[])
      .filter(({ kind }) => kind !== "comment");
    const hash = source.text.lastIndexOf("#", index);
    const signature: Token[] = [text("#define "), { kind: "symbol", text: name, target: id }];
    const params: Param[] = [];
    if (this.#isFunctionLike(cursor)) {
      const close = tokens.findIndex((token) => token.text === ")");
      signature.push(text("("));
      let previous: Param | undefined;
      for (const token of tokens.slice(2, close)) {
        if (token.text === ",") append(signature, text(", "));
        else if (token.text === "..." && previous && signature.at(-1)?.kind === "param") {
          // GNU's `args...`.
          previous.type = [text("...")];
          signature.push(text("..."));
        } else {
          const isVariadic = token.text === "...";
          const range = source.range(source.index(token.start), source.index(token.end));
          previous = { name: isVariadic ? null : token.text, type: isVariadic ? [text("...")] : [], default: null, range };
          params.push(previous);
          append(signature, isVariadic ? text("...") : { kind: "param", text: token.text });
        }
      }
      append(signature, text(")"));
    }
    return {
      id, kind: "macro", name, specializationArgs: null, qualifiedName: name, parent: null, access: "public",
      range: source.range(hash, source.index(end.offset)),
      nameRange: source.range(index, index + name.length),
      isDefinition: true, signature, templateParams: [], constraints: [], params, returnType: null, type: null,
      attributes: [], qualifiers: [], bases: [], requirements: [], specializationOf: null, isFriend: false, isAnonymous: false,
    };
  }

  #range(facts: HeaderFacts, [start, end]: Range): SourceRange {
    return facts.source.range(facts.tokens.at(start).start, facts.tokens.at(Math.max(start, end - 1)).end);
  }

  /** The tokens with what they refer to. White space becomes one space. */
  #emit(facts: HeaderFacts, indexes: readonly number[], own: { id: string; range: Range } | false = false): Token[] {
    const { tokens, references, macros } = facts;
    const result: Token[] = [];
    indexes.forEach((i, n) => {
      const token = tokens.at(i);
      const previous = indexes[n - 1];
      // Where something was left out, the space may have been on its other side.
      const space = previous !== undefined && (tokens.at(previous + 1).gap || token.gap) ? " " : "";
      const isOwn = own && i >= own.range[0] && i < own.range[1];
      const last = result.at(-1);
      if (isOwn && i > own.range[0] && last?.kind === "symbol") {
        // One token for all of `operator new`.
        last.text += space + token.text;
        return;
      }
      if (space) append(result, text(space));
      if (isOwn) result.push({ kind: "symbol", text: token.text, target: own.id });
      else append(result, this.#token(token.text, token.kind === "identifier" ? (macros.get(token.start) ?? references.get(token.start)) : undefined));
    });
    return result;
  }

  #token(value: string, reference: { target: Target | null } | undefined): Token {
    if (!reference) return text(value);
    return reference.target
      ? { kind: "symbol", text: value, target: this.#resolve(reference.target) }
      : { kind: "param", text: value };
  }
}

/** Works something out when it is first needed. */
function lazy<T>(work: () => T): () => T {
  let result: { value: T } | undefined;
  return () => (result ??= { value: work() }).value;
}

const text = (value: string): Token => ({ kind: "text", text: value });

/** Adds a token, joining neighbouring pieces of text. */
function append(tokens: Token[], token: Token): void {
  const last = tokens.at(-1);
  if (token.kind === "text" && last?.kind === "text") last.text += token.text;
  else tokens.push(token);
}

const list = ([start, end]: Range): number[] => Array.from({ length: Math.max(0, end - start) }, (_, n) => start + n);

const textOf = ({ tokens }: HeaderFacts, indexes: readonly number[]): string => indexes.map((i) => tokens.text(i)).join(" ");

const isDeclaration = (kind: string): boolean => kind in HANDLED || TEMPLATES.has(kind) || TRANSPARENT.has(kind);

/** Whether it comes out of a macro, so that the file doesn't show its parts. */
const isGenerated = ({ facts, index, expansion }: Entry): boolean => index !== expansion || facts.macros.has(index);
