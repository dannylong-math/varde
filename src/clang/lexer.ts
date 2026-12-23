/**
 * The tokens of a file that make up its C++: without comments, preprocessor lines, code that `#if` left out and
 * `RawFile.noise`.
 */
import type { ClangToken } from "./ffi.ts";
import type { MacroUse } from "./references.ts";
import type { Source } from "./source.ts";

export interface Lexeme {
  text: string;
  kind: Exclude<ClangToken["kind"], "comment">;
  /** UTF-16 indexes. */
  start: number;
  end: number;
  /** Whether white space or a comment comes before it. */
  gap: boolean;
}

/** A stretch of a file, in UTF-16 indexes. */
export interface Span {
  start: number;
  end: number;
}

/** Not an object, which would also have a `toString`. */
const CLOSERS: ReadonlyMap<string, string> = new Map([["(", ")"], ["[", "]"], ["{", "}"]]);

export class Lexemes {
  readonly list: readonly Lexeme[];
  /** For each bracket, where its partner is. */
  readonly #partners = new Map<number, number>();

  readonly #end: Lexeme;

  constructor(list: readonly Lexeme[]) {
    this.list = list;
    const end = Math.max(0, ...list.slice(-1).map((last) => last.end));
    this.#end = { text: "", kind: "punctuation", start: end, end, gap: false };
    const open: number[] = [];
    list.forEach(({ text }, i) => {
      if (CLOSERS.has(text)) open.push(i);
      // Only the arguments of a macro can have a `{` that they don't close, as in `OPEN(namespace a {)`.
      if (text === ")" && open.some((one) => this.text(one) === "(")) while (this.text(open.at(-1) as number) === "{") open.pop();
      const last = open.at(-1);
      if (last !== undefined && CLOSERS.get(this.text(last)) === text) {
        open.pop();
        this.#partners.set(last, i).set(i, last);
      }
    });
  }

  /** Outside the file, where parts of unfinished code can seem to be, this gives an empty token at the end. */
  at(i: number): Lexeme {
    return this.list[i] ?? this.#end;
  }

  text(i: number): string {
    return this.at(i).text;
  }

  /** The other bracket of a pair of (), [] or {}. A bracket without partner is its own. */
  partner(i: number): number {
    return this.#partners.get(i) ?? i;
  }

  /** The first token that ends after `index`; the number of tokens if there is none. */
  find(index: number): number {
    let low = 0;
    let high = this.list.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (this.at(middle).end <= index) low = middle + 1;
      else high = middle;
    }
    return low;
  }
}

/** @param macros Where macros are used. */
export function lex(
  tokens: readonly ClangToken[], source: Source, skipped: readonly Span[], macros: ReadonlyMap<number, Pick<MacroUse, "isNothing" | "isPragma" | "isFunctionLike">>,
): { lexemes: Lexemes; noise: Span[] } {
  const noise: Span[] = [];
  /** How many brackets of a pragma are open; null before the first one, and undefined outside pragmas. */
  let pragma: number | null | undefined;
  /** The same in the use of any other macro with arguments, which are shown as written: `DECLARE(API, go)`. */
  let use: number | undefined;
  const list: Lexeme[] = [];
  let previousEnd = 0;
  let directive = false;
  /** Whether the token before this one was left out. */
  let commented = false;
  for (const token of tokens) {
    const start = source.index(token.extent.start.offset);
    const end = source.index(token.extent.end.offset);
    const between = source.text.slice(previousEnd, start);
    // A directive goes on to the first line break without a backslash before it.
    const newLine = previousEnd === 0 || /(^|[^\\\r])\r?[\n\r]/.test(between);
    directive = (directive && !newLine) || (token.text === "#" && newLine);
    const gap = between !== "" || commented;
    previousEnd = end;
    commented = token.kind === "comment";
    if (token.kind === "comment" || directive) continue;
    if (skipped.some((span) => span.start <= start && end <= span.end)) continue;
    const { kind, text } = token;
    const macro = macros.get(start);
    if (pragma === null && text !== "(") pragma = undefined;
    if (pragma !== undefined) {
      pragma = (pragma ?? 0) + Number(text === "(") - Number(text === ")");
      (noise.at(-1) as Span).end = end;
      if (pragma === 0) pragma = undefined;
      commented = true;
      continue;
    }
    if (use !== undefined) {
      use += Number(text === "(") - Number(text === ")");
      if (use === 0) use = undefined;
    } else if (text === "_Pragma" || macro?.isPragma() || macro?.isNothing()) {
      if (!macro?.isNothing()) pragma = null;
      noise.push({ start, end });
      commented = true;
      continue;
    } else if (macro?.isFunctionLike()) use = 0;
    // `>>` may close two template argument lists.
    if (text === ">>") {
      list.push({ text: ">", kind, start, end: start + 1, gap }, { text: ">", kind, start: start + 1, end, gap: false });
    } else list.push({ text, kind, start, end, gap });
  }
  return { lexemes: new Lexemes(list), noise };
}
