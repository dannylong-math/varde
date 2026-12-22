/**
 * Finds the parts of a declaration in its tokens: template parameters, return type, constraints and so on.
 *
 * Clang has already checked the code and says what kind of declaration it is and where its name is, so this only
 * has to find where each part starts and ends. libclang doesn't tell that reliably: attributes, template headers
 * and trailing parts are missing from many of its ranges, differently in each version.
 *
 * Everything here is a position in the list of tokens. `[start, end)` excludes `end`.
 */
import type { Access } from "../core/raw.ts";
import type { Lexemes } from "./lexer.ts";

export type Range = readonly [start: number, end: number];

/** What the parser has to ask about a name. */
export interface Names {
  /** A variable or value parameter, so that `<` after it means "less than". */
  isValue(i: number): boolean;
  isMacro(i: number): boolean;
  /** A macro for attributes or specifiers, such as an export macro. */
  isSpecifierMacro(i: number): boolean;
  /** The name of a function parameter or template parameter, where that is declared. */
  isParameterName(i: number): boolean;
  /** The name of a variable, field, function or typedef, where that is declared. */
  isDeclarator(i: number): boolean;
}

export interface ParamShape {
  range: Range;
  name: number | null;
  /** For template parameters, what comes before the name. */
  type: number[];
  default: Range | null;
  isPack: boolean;
}

export interface BaseShape {
  access: Access | null;
  isVirtual: boolean;
  type: Range;
}

/**
 * Code that libclang doesn't show the inside of, so that its names have to be looked up in another way.
 * `value` is an expression or type, `parameter` a constrained `auto`, and `variable` a whole variable template.
 */
export interface Fragment {
  kind: "value" | "parameter" | "variable";
  range: Range;
}

export interface Shape {
  range: Range;
  /** The first token after the template headers and their requires clause. */
  bodyStart: number;
  /** Earlier declarators in the same statement: `*a, ` for `b` in `int *a, b;`. Usually empty. */
  skipped: Range;
  signature: number[];
  name: Range;
  specializationArgs: Range | null;
  /** Of the last template header. */
  templateParams: ParamShape[];
  constraints: Range[];
  /** The brackets around the parameters. */
  paramList: Range | null;
  params: ParamShape[];
  returnType: number[] | null;
  type: number[] | null;
  attributes: string[];
  qualifiers: string[];
  bases: BaseShape[];
  requirements: { tokens: Range; range: Range }[];
  /** Whether the name is written as `Class::name`. */
  isQualified: boolean;
  fragments: Fragment[];
}

const SPECIFIERS = new Set([
  "static", "inline", "constexpr", "consteval", "constinit", "virtual", "explicit", "friend", "extern", "thread_local",
  "mutable", "register", "__inline", "__inline__", "__forceinline", "__extension__",
]);
/** These take something in brackets. */
const CALL_SPECIFIERS = new Set(["explicit", "alignas", "__attribute__", "__declspec", "noexcept", "throw"]);
const QUALIFIERS = new Set(["const", "volatile", "&", "&&"]);
const CLASS_KEYS = new Set(["class", "struct", "union", "enum", "namespace"]);
const ACCESS = new Set(["public", "protected", "private"]);
const CV = new Set(["const", "volatile", "__restrict", "__restrict__"]);

/** Whether a macro's replacement text is nothing but attributes and specifiers. */
export function isSpecifierText(tokens: readonly string[]): boolean {
  const [first, second] = tokens;
  return (
    (first === "[" && second === "[") ||
    first === "__attribute__" ||
    first === "__declspec" ||
    tokens.every((text) => SPECIFIERS.has(text))
  );
}

export class Parser {
  readonly #tokens: Lexemes;
  readonly #names: Names;
  readonly #angles = new Map<number, number | null>();

  constructor(tokens: Lexemes, names: Names) {
    this.#tokens = tokens;
    this.#names = names;
  }

  // ---------------------------------------------------------------- whole declarations

  /** A function of any kind, with the name at `name`. */
  function(start: number, name: number): Shape {
    const shape = this.#open(start, name);
    const { attributes } = shape;
    const declarator = this.#nestedNameStart(name);
    shape.isQualified = declarator !== name;
    const before = this.#specifiers(this.#declaratorTokens(shape, declarator), shape);

    this.#constrainedAuto(before, shape);
    let i = this.#specializationArgs(shape);
    const isConversion = this.#text(name) === "operator" && shape.name[1] === name + 1;
    const conversion: number[] = [];
    // The type of a conversion is part of its name.
    if (isConversion) {
      while (this.#text(i) !== "(" && this.#text(i) !== "") conversion.push(i++);
      shape.name = [name, i];
    }
    if (this.#text(i) === "(") {
      const close = this.#tokens.partner(i);
      shape.paramList = [i, close + 1];
      shape.params = this.#split([i + 1, close]).map((range) => this.#param(range, shape));
      const [only] = shape.params;
      if (shape.params.length === 1 && only?.type.length === 1 && this.#text(only.type[0] as number) === "void") shape.params = [];
      i = close + 1;
    }

    let trailing: number[] | null = null;
    const after: number[] = [];
    for (;;) {
      const text = this.#text(i);
      if (QUALIFIERS.has(text)) {
        shape.qualifiers.push(text);
        i++;
      } else if (text === "override" || text === "final") {
        attributes.push(text);
        i++;
      } else if (CALL_SPECIFIERS.has(text) || this.#names.isMacro(i)) {
        i = this.#callSpecifier(i, shape);
      } else if (text === "[" && this.#text(i + 1) === "[") {
        i = this.#attributeList(i, attributes);
      } else if (text === "->") {
        const end = this.#scan(i + 1, new Set(["requires", "{", "=", "override", "final", ",", ";", ":"]));
        trailing = this.#list([i + 1, end]);
        i = end;
      } else if (text === "requires") {
        const end = this.#constraint(i + 1);
        shape.constraints.push([i + 1, end]);
        i = end;
      } else if (text === "=") {
        const end = this.#scan(i, new Set([",", ";"]));
        // The same for `=default`.
        attributes.push(`= ${this.join([i + 1, end])}`);
        i = end;
      } else if (text === ")" || text === "[") {
        // The rest of a return type that goes around the function, as in `int (*f())[3]`.
        const end = text === ")" ? i + 1 : this.#tokens.partner(i) + 1;
        after.push(...this.#list([i, end]));
        i = end;
        if (text === ")" && this.#text(i) === "(") {
          const close = this.#tokens.partner(i) + 1;
          after.push(...this.#list([i, close]));
          i = close;
        }
      } else break;
    }

    if (isConversion) shape.returnType = conversion;
    else if (trailing) shape.returnType = trailing;
    else if (before.length + after.length > 0) shape.returnType = [...before, ...after];
    const end = this.#skipFunctionBody(i);
    return this.#close(shape, i, end, end === i);
  }

  /** A variable, field, typedef or variable template. */
  variable(start: number, name: number): Shape {
    const shape = this.#open(start, name);
    const declarator = this.#nestedNameStart(name);
    shape.isQualified = declarator !== name;
    const before = this.#specifiers(this.#declaratorTokens(shape, declarator), shape).filter(
      (i) => this.#text(i) !== "typedef",
    );
    this.#constrainedAuto(before, shape);
    let i = this.#specializationArgs(shape);
    const after: number[] = [];
    let inBrackets = false;
    for (;;) {
      const text = this.#text(i);
      if (text === "[" && this.#text(i + 1) === "[") i = this.#attributeList(i, shape.attributes);
      else if (this.#names.isSpecifierMacro(i)) i = this.#callSpecifier(i, shape);
      // One for the size of an array, for example.
      else if (this.#names.isMacro(i)) after.push(i++);
      else if (text === ")") {
        inBrackets = true;
        after.push(i++);
        // Without brackets around the name, this would be an initialiser.
      } else if (text === "[" || (text === "(" && (inBrackets || this.#isTypedef(shape)))) {
        const end = this.#tokens.partner(i) + 1;
        after.push(...this.#list([i, end]));
        i = end;
      } else if (inBrackets && (QUALIFIERS.has(text) || text === "noexcept")) after.push(i++);
      else break;
    }
    shape.type = [...before, ...after];
    const end = this.#scan(i, new Set([",", ";"]));
    return this.#close(shape, end, end);
  }

  /** `using name = type;`, also as a template. */
  alias(start: number, name: number): Shape {
    const shape = this.#open(start, name);
    let i = name + 1;
    if (this.#text(i) === "[") i = this.#attributeList(i, shape.attributes);
    const end = this.#scan(i, new Set([";"]));
    shape.type = this.#list([i + 1, end]);
    return this.#close(shape, end, end);
  }

  concept(start: number, name: number): Shape {
    const shape = this.#open(start, name);
    const end = this.#scan(name, new Set([";"]));
    for (let i = name; i < end; i++) {
      if (this.#text(i) !== "requires") continue;
      const params = this.#text(i + 1) === "(" ? this.#tokens.partner(i + 1) : i;
      const close = this.#tokens.partner(params + 1);
      let first = params + 2;
      while (first < close) {
        const last = this.#scan(first, new Set([";"]));
        shape.requirements.push({ tokens: [first, last], range: [first, Math.min(last + 1, close)] });
        first = last + 1;
      }
      i = Math.max(i, close);
    }
    return this.#close(shape, end, end);
  }

  enumerator(name: number): Shape {
    const shape = this.#open(name, name);
    if (this.#text(name + 1) === "[") this.#attributeList(name + 1, shape.attributes);
    const end = this.#scan(name, new Set([","]));
    return this.#close(shape, end, end);
  }

  /** A class, union or enum. `name` is null when it has none. */
  tag(start: number, name: number | null): Shape {
    const shape = this.#open(start, name ?? start);
    let key = shape.bodyStart;
    while (!CLASS_KEYS.has(this.#text(key))) key++;
    if (name === null) shape.name = [key, key + 1];
    const isEnum = this.#text(key) === "enum";
    const declarator = name === null ? key + 1 : this.#nestedNameStart(name);
    shape.isQualified = name !== null && declarator !== name;
    // What is left over is `class` in `enum class`, or `friend`.
    this.#specifiers([...this.#list([shape.bodyStart, key]), ...this.#list([key + 1, declarator])], shape);

    let i = name === null ? key + 1 : this.#specializationArgs(shape);
    if (name === null) i = this.#scan(i, new Set([":", "{"]));
    if (this.#text(i) === "final") shape.attributes.push(this.#text(i++));
    if (this.#text(i) === ":") {
      const end = this.#scan(i + 1, new Set(["{", ";"]));
      if (isEnum) {
        shape.type = this.#list([i + 1, end]);
        shape.fragments.push({ kind: "value", range: [i + 1, end] });
      } else shape.bases = this.#split([i + 1, end]).map((range) => this.#base(range));
      i = end;
    }
    return this.#close(shape, i, this.#text(i) === "{" ? this.#tokens.partner(i) + 1 : i);
  }

  /** `name` is null for an anonymous namespace. */
  namespace(start: number, name: number | null): Shape {
    const shape = this.#open(start, name ?? start);
    let key = start;
    while (this.#text(key) !== "namespace") key++;
    if (name === null) shape.name = [key, key + 1];
    const [, end] = shape.name;
    this.#specifiers([...this.#list([start, key]), ...this.#list([key + 1, name ?? key + 1])], shape);
    // In `namespace a::b {`, the brackets belong to both.
    const body = this.#scan(end, new Set(["{"]));
    return this.#close(shape, end, this.#tokens.partner(body) + 1, false);
  }

  /** A declaration that comes out of a macro, whose parts can't be seen in the file. `last` is where Clang says it ends. */
  generated(start: number, macro: number, last: number, isNamespace: boolean): Shape {
    const shape = this.#open(start, macro);
    shape.name = [macro, macro + 1];
    const end = this.#text(macro + 1) === "(" ? this.#tokens.partner(macro + 1) + 1 : macro + 1;
    // In `TEST(a) { ... }`, the body is not in the macro.
    const signatureEnd = isNamespace ? end : Math.min(this.#scan(end, new Set(["{", ";"])), Math.max(end, last));
    return this.#close(shape, signatureEnd, Math.max(end, last), !isNamespace);
  }

  // ---------------------------------------------------------------- helpers for callers

  /** Where the statement starts that `i` is in. `isBoundary` says which macros stand for whole declarations. */
  statementStart(i: number, isBoundary: (i: number) => boolean): number {
    let start = i;
    while (start > 0) {
      const text = this.#text(start - 1);
      if (text === ";" || text === "{" || text === "}") break;
      if (text === ":" && ACCESS.has(this.#text(start - 2))) break;
      const open = this.#tokens.partner(start - 1);
      if (isBoundary(start - 1) || (text === ")" && isBoundary(open - 1))) break;
      start = Math.min(open, start - 1);
    }
    return start;
  }

  /** The tokens of a name, which are several for operators and destructors. */
  nameRange(i: number): Range {
    const text = this.#text(i);
    if (text === "~") return [i, i + 2];
    if (text !== "operator") return [i, i + 1];
    const next = this.#tokens.list[i + 1];
    const following = this.#text(i + 2);
    if (next?.text === "(" || next?.text === "[") return [i, i + 3];
    if (next?.text === "new" || next?.text === "delete") return [i, following === "[" ? i + 4 : i + 2];
    if (next?.text === "co_await") return [i, i + 2];
    // `operator"" _km` and `operator""_km`.
    if (next?.kind === "literal") return [i, following === "(" || following === "<" ? i + 2 : i + 3];
    // `>>` was split.
    if (next?.text === ">" && following === ">") return [i, i + 3];
    if (next?.kind === "punctuation" && next.text !== "::") return [i, i + 2];
    return [i, i + 1];
  }

  /** The tokens as text, with single spaces. */
  join(range: Range): string {
    return this.#list(range)
      .map((i, n) => (n > 0 && this.#tokens.at(i).gap ? " " : "") + this.#text(i))
      .join("");
  }

  // ---------------------------------------------------------------- parts

  #text(i: number): string {
    return this.#tokens.text(i);
  }

  #list([start, end]: Range): number[] {
    return Array.from({ length: Math.max(0, end - start) }, (_, n) => start + n);
  }

  /** Reads the template headers, and the requires clause after them. */
  #open(start: number, name: number): Shape {
    const shape: Shape = {
      range: [start, start], bodyStart: start, skipped: [start, start], signature: [], name: this.nameRange(name), specializationArgs: null,
      templateParams: [], constraints: [], paramList: null, params: [], returnType: null, type: null, attributes: [],
      qualifiers: [], bases: [], requirements: [], isQualified: false, fragments: [],
    };
    let i = start;
    while (this.#text(i) === "template" && this.#text(i + 1) === "<") {
      const close = this.#angleEnd(i + 1);
      shape.templateParams = this.#split([i + 2, close]).map((range) => this.#templateParam(range, shape));
      i = close + 1;
      shape.constraints = [];
      if (this.#text(i) === "requires") {
        const end = this.#constraint(i + 1);
        shape.constraints.push([i + 1, end]);
        i = end;
      }
    }
    shape.bodyStart = i;
    return shape;
  }

  /**
   * `signatureEnd` is where the body or the final `;` starts, and `end` is the token after the declaration.
   * `isTerminated` says whether a `;` or `,` there still belongs to it.
   */
  #close(shape: Shape, signatureEnd: number, end: number, isTerminated = true): Shape {
    const [start] = shape.range;
    const [skipStart, skipEnd] = shape.skipped;
    shape.signature = this.#list([start, signatureEnd]).filter((i) => i < skipStart || i >= skipEnd);
    shape.range = [start, isTerminated && [";", ","].includes(this.#text(end)) ? end + 1 : end];
    // The classes in member pointers: `A` in `int A::*`.
    for (const i of shape.signature) {
      if (this.#text(i) !== "::" || this.#text(i + 1) !== "*") continue;
      shape.fragments.push({ kind: "value", range: [this.#nestedNameStart(i + 1), i] });
    }
    return shape;
  }

  /**
   * The tokens from the end of the template headers up to the name. In `int a, *b;`, those for `b` are
   * `int` and `*`.
   */
  #declaratorTokens(shape: Shape, declarator: number): number[] {
    const { bodyStart } = shape;
    const commas = this.#commas([bodyStart, declarator]);
    const last = commas.at(-1);
    if (last === undefined) return this.#list([bodyStart, declarator]);
    let first = bodyStart;
    while (!this.#names.isDeclarator(first)) first = this.#text(first) === "{" ? this.#tokens.partner(first) + 1 : first + 1;
    shape.skipped = [this.#declaratorStart(first), last + 1];
    return [...this.#list([bodyStart, this.#declaratorStart(first)]), ...this.#list([last + 1, declarator])];
  }

  /** Goes back from a name over `*`, `&`, `const` and `(`. */
  #declaratorStart(name: number): number {
    let i = name;
    for (;;) {
      const text = this.#text(i - 1);
      if (["*", "&", "&&", "("].includes(text)) i--;
      else if (CV.has(text) && ["*", ...CV].includes(this.#text(i - 2))) i--;
      else if (text === "::") i = this.#nestedNameStart(i);
      else return i;
    }
  }

  /** Goes back over `A<T>::B::` before a name. */
  #nestedNameStart(name: number): number {
    let i = name;
    while (this.#text(i - 1) === "::") {
      let k = i - 2;
      if (this.#text(k) === ">") {
        let depth = 0;
        do {
          if (this.#text(k) === ">") depth++;
          if (this.#text(k) === "<") depth--;
          k = Math.min(this.#tokens.partner(k), k) - 1;
        } while (depth > 0 && k >= 0);
      }
      if (this.#tokens.list[k]?.kind !== "identifier") return i - 1;
      i = this.#text(k - 1) === "template" ? k - 1 : k;
    }
    return i;
  }

  /** Takes the attributes and specifiers out of `tokens`, and returns the rest. */
  #specifiers(tokens: readonly number[], shape: Shape): number[] {
    const rest: number[] = [];
    const last = tokens.at(-1) ?? -1;
    for (let n = 0; n < tokens.length; n++) {
      const i = tokens[n] as number;
      const text = this.#text(i);
      const partner = this.#tokens.partner(i);
      let next = i + 1;
      if (text === "[" && this.#text(i + 1) === "[") next = this.#attributeList(i, shape.attributes);
      else if (CALL_SPECIFIERS.has(text) || this.#names.isSpecifierMacro(i)) next = this.#callSpecifier(i, shape);
      else if (text === "extern" && this.#tokens.list[i + 1]?.kind === "literal") {
        next = i + 2;
        shape.attributes.push(this.join([i, next]));
      } else if (SPECIFIERS.has(text)) shape.attributes.push(text);
      else {
        // What is inside brackets belongs to the type, unless the brackets go around the name.
        if (partner > i && partner <= last) next = partner + 1;
        rest.push(...this.#list([i, next]));
      }
      n += next - i - 1;
    }
    return rest;
  }

  /** `noexcept`, `alignas(16)`, or a macro. Returns what comes after. */
  #callSpecifier(i: number, shape: Shape): number {
    const hasBrackets = this.#text(i + 1) === "(";
    const end = hasBrackets ? this.#tokens.partner(i + 1) + 1 : i + 1;
    shape.attributes.push(this.join([i, end]));
    if (hasBrackets && ["explicit", "alignas", "noexcept"].includes(this.#text(i))) {
      shape.fragments.push({ kind: "value", range: [i + 2, end - 1] });
    }
    return end;
  }

  /** `[[a, b(1)]]`, one or several times. Returns what comes after. */
  #attributeList(start: number, attributes: string[]): number {
    let i = start;
    while (this.#text(i) === "[" && this.#text(i + 1) === "[") {
      const close = this.#tokens.partner(i);
      attributes.push(...this.#split([i + 2, close - 1]).map((range) => this.join(range)));
      i = close + 1;
    }
    return i;
  }

  #specializationArgs(shape: Shape): number {
    const [, end] = shape.name;
    const close = this.#text(end) === "<" ? this.#angleEnd(end) : null;
    if (close === null) return end;
    shape.specializationArgs = [end, close + 1];
    shape.fragments.push(...this.#split([end + 1, close]).map((range): Fragment => ({ kind: "value", range })));
    return close + 1;
  }

  #param(range: Range, shape: Shape): ParamShape {
    const [start, end] = range;
    const assign = this.#scan(start, new Set(["="]), end);
    const name = this.#list([start, assign]).find((i) => this.#names.isParameterName(i)) ?? null;
    // Attributes of a parameter are not attributes of the function.
    const ignored: Shape = { ...shape, attributes: [] };
    const type = this.#specifiers(this.#list([start, assign]), ignored).filter(
      (i) => i !== name && this.#text(i) !== "this",
    );
    return { range, name, type, default: assign < end ? [assign + 1, end] : null, isPack: this.#hasEllipsis([start, assign]) };
  }

  #templateParam(range: Range, shape: Shape): ParamShape {
    const [start, end] = range;
    const assign = this.#scan(start, new Set(["="]), end);
    const tokens = this.#list([start, assign]);
    // In `template<class T> class C`, the last one is meant.
    const name = tokens.findLast((i) => this.#names.isParameterName(i)) ?? null;
    this.#constrainedAuto(tokens, shape);
    return {
      range,
      name,
      type: tokens.filter((i) => i !== name),
      default: assign < end ? [assign + 1, end] : null,
      isPack: this.#hasEllipsis([start, assign]),
    };
  }

  /** `Concept auto` as the type of something that isn't a parameter. */
  #constrainedAuto(type: readonly number[], shape: Shape): void {
    const auto = type.find((i) => this.#text(i) === "auto");
    if (auto !== undefined) shape.fragments.push({ kind: "parameter", range: [type[0] as number, auto + 1] });
  }

  #hasEllipsis([start, end]: Range): boolean {
    return this.#scan(start, new Set(["..."]), end) < end;
  }

  #base([start, end]: Range): BaseShape {
    let i = start;
    let access: Access | null = null;
    let isVirtual = false;
    for (;;) {
      const text = this.#text(i);
      if (text === "virtual") isVirtual = true;
      else if (ACCESS.has(text)) access = text as Access;
      else return { access, isVirtual, type: [i, end] };
      i++;
    }
  }

  // ---------------------------------------------------------------- scanning

  /** Goes on to one of `stops` outside brackets, or to `end`, or to a bracket that closes what is around it. */
  #scan(start: number, stops: ReadonlySet<string>, end = this.#tokens.list.length): number {
    let i = start;
    while (i < end) {
      const text = this.#text(i);
      if (stops.has(text)) return i;
      if (text === ")" || text === "]" || text === "}") return i;
      if (text === "<" && this.#opensAngle(i)) i = this.#angleEnd(i) + 1;
      else i = this.#tokens.partner(i) + 1;
    }
    return end;
  }

  #commas([start, end]: Range): number[] {
    const commas: number[] = [];
    let i = start;
    while (i < end) {
      // A bracket around the name is not closed before it.
      if (this.#text(i) === ",") commas.push(i++);
      else if (this.#text(i) === "<" && this.#opensAngle(i)) i = this.#angleEnd(i) + 1;
      else i = this.#tokens.partner(i) < end ? Math.max(this.#tokens.partner(i), i) + 1 : i + 1;
    }
    return commas;
  }

  /** The parts between commas; none if there is nothing. */
  #split(range: Range): Range[] {
    const [start, end] = range;
    if (start >= end) return [];
    const commas = this.#commas(range);
    return [...commas, end].map((comma, n) => [n === 0 ? start : (commas[n - 1] as number) + 1, comma]);
  }

  /** Whether `<` starts template arguments, instead of meaning "less than". */
  #opensAngle(i: number): boolean {
    const before = this.#tokens.list[i - 1];
    if (!before || before.kind === "literal" || before.text === ")" || this.#names.isValue(i - 1)) return false;
    return this.#angleClose(i) !== null;
  }

  /** The `>` for the `<` at `i`; `i` itself when there is none. */
  #angleEnd(i: number): number {
    return this.#angleClose(i) ?? i;
  }

  #angleClose(start: number): number | null {
    let close = this.#angles.get(start);
    if (close === undefined) {
      close = this.#findAngleClose(start);
      this.#angles.set(start, close);
    }
    return close;
  }

  #findAngleClose(start: number): number | null {
    let i = start + 1;
    for (;;) {
      const text = this.#text(i);
      if (text === ">") return i;
      if (["", ";", ")", "]", "}"].includes(text)) return null;
      if (text === "<" && this.#opensAngle(i)) i = this.#angleEnd(i) + 1;
      else i = this.#tokens.partner(i) + 1;
    }
  }

  /** The end of the constraint in a requires clause: names, brackets and requires expressions with && and ||. */
  #constraint(start: number): number {
    let i = this.#primaryConstraint(start);
    while (["&&", "||", "and", "or"].includes(this.#text(i))) i = this.#primaryConstraint(i + 1);
    return i;
  }

  #primaryConstraint(start: number): number {
    if (this.#text(start) === "(") return this.#tokens.partner(start) + 1;
    if (this.#text(start) === "requires") {
      const body = this.#text(start + 1) === "(" ? this.#tokens.partner(start + 1) + 1 : start + 1;
      return this.#tokens.partner(body) + 1;
    }
    let i = this.#text(start) === "::" ? start + 1 : start;
    for (;;) {
      if (this.#text(i) === "template") i++;
      i++;
      if (this.#text(i) === "<") i = this.#angleEnd(i) + 1;
      if (this.#text(i) !== "::") return i;
      i++;
    }
  }

  /** From the end of the signature to the end of the declaration. */
  #skipFunctionBody(start: number): number {
    let i = start;
    const isTry = this.#text(i) === "try";
    if (isTry) i++;
    if (this.#text(i) === ":") {
      // Member initialisers: `a(1), b<T>{2}...`
      do {
        i = this.#scan(i + 1, new Set(["(", "{"]));
        i = this.#tokens.partner(i) + 1;
        if (this.#text(i) === "...") i++;
      } while (this.#text(i) === ",");
    }
    if (this.#text(i) === "{") i = this.#tokens.partner(i) + 1;
    while (isTry && this.#text(i) === "catch") i = this.#tokens.partner(this.#tokens.partner(i + 1) + 1) + 1;
    return i;
  }

  #isTypedef({ bodyStart }: Shape): boolean {
    return this.#text(bodyStart) === "typedef";
  }
}
