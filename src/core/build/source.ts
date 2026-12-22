/** One file: its comments, and what is code when comments, directives, skipped lines and noise are taken away. */
import { type Comment, type DocComment, type Position, positionAt, scanComments, startsOfLines, countWhere } from "../comments/scan.ts";
import type { RawFile, SourceRange } from "../raw.ts";

/** Replaces a stretch by spaces, so that all offsets stay the same. */
const blank = (text: string): string => text.replace(/[^\n]/g, " ");

/** Directives, and before them what may contain `#` at the start of a line or a quote: strings and characters. */
const DIRECTIVE =
  /(?<directive>^[ \t]*#(?:\\\r?\n|[^\n])*)|(?<![\p{L}\p{N}_$])(?:u8|[uUL])?R"(?<mark>[^()\\\s"]{0,16})\([^]*?\)\k<mark>"|"(?:[^"\\\n]|\\[^])*"|'(?:[^'\\\n]|\\[^'\n]*.)'/gmu;
const GUARD = /^(?:ifndef\s+(\w+)|if\s*!\s*defined\s*(?:\(\s*(\w+)\s*\)|(\w+)))$/;

interface Stretch {
  start: number;
  end: number;
}

export class SourceText {
  readonly path: string;
  readonly text: string;
  readonly include: string | null;
  /** Documentation comments that the preprocessor did not skip. */
  readonly comments: DocComment[];
  readonly skipped: { startLine: number; endLine: number; comments: DocComment[] }[];
  /** The text with spaces in place of comments. */
  readonly uncommented: string;
  /** The text with spaces in place of comments, directives, `RawFile.noise` and what the preprocessor skipped. */
  readonly code: string;
  /** Where the `#define` of the include guard is; null if there is none. */
  readonly guard: Stretch | null;
  readonly #lineStarts: number[];
  readonly #directives: readonly Stretch[];

  constructor({ path, text, include, skipped, noise }: RawFile) {
    this.path = path;
    this.text = text;
    this.include = include;
    this.#lineStarts = startsOfLines(text);
    const comments = scanComments(path, text);
    this.uncommented = blankAll(text, comments.map(({ range }) => range));
    const lines = skipped.map(({ startLine, endLine }) => ({
      start: this.#lineStarts[startLine - 1] as number, end: this.#lineStarts[endLine] ?? text.length,
    }));
    const directives: Stretch[] = [];
    this.code = blankAll(blankAll(this.uncommented, lines), noise).replace(DIRECTIVE, (found, directive: string | undefined, _mark, start: number) => {
      if (directive === undefined) return found;
      directives.push({ start, end: start + found.length });
      return blank(found);
    });
    this.#directives = directives;
    this.guard = this.#findGuard(directives);
    const docs = comments.filter((comment: Comment) => comment.kind === "doc");
    this.skipped = skipped.map((range) => ({
      ...range, comments: docs.filter(({ range: { line } }) => range.startLine <= line && line <= range.endLine),
    }));
    const hidden = new Set(this.skipped.flatMap((range) => range.comments));
    this.comments = docs.filter((comment) => !hidden.has(comment));
  }

  /** The `#define A` after an `#ifndef A` that goes around everything in the file. */
  #findGuard(directives: readonly Stretch[]): Stretch | null {
    const words = directives.map(({ start, end }) => this.uncommented.slice(start, end).replace(/^[ \t]*#[ \t]*/, "").trim());
    const [condition = "", define = ""] = words;
    const name = GUARD.exec(condition)?.slice(1).find(Boolean);
    if (name === undefined || !define.startsWith("define") || define.replace(/^define\s+/, "") !== name) return null;
    // The `#endif` that belongs to the first one.
    const depths: number[] = [];
    for (const word of words) depths.push((depths.at(-1) ?? 0) + (word.startsWith("if") ? 1 : /^endif\b/.test(word) ? -1 : 0));
    const end = depths.indexOf(0);
    const own = directives[1] as Stretch;
    const last = directives[end];
    if (!last || this.nextCode(0) < own.end || this.nextCode(last.end) < this.text.length) return null;
    // Without anything in it, it is a macro with a default.
    return end > 2 || this.nextCode(own.end) < last.start ? own : null;
  }

  /**
   * The condition that decides about the lines from here on. For an `#else`, that is the one before it, and `words` say
   * so. Skipped directives are no directives for the preprocessor, but this counts them, to find the right one.
   */
  conditionBefore(line: number): { condition: string; words: string } {
    const end = this.startOfLine(line);
    const open: string[][] = [];
    for (const { 0: found, index } of this.uncommented.matchAll(/^[ \t]*#[ \t]*(?:if|el|endif)(?:\\\r?\n|[^\n])*/gm)) {
      if (index >= end) break;
      const text = found.replace(/\\\r?\n/g, " ").replace(/\s+/g, " ").replace(/^ ?# ?/, "#").trim();
      if (text.startsWith("#if")) open.push([text]);
      else if (text.startsWith("#endif")) open.pop();
      else open.at(-1)?.push(text);
    }
    // An `#endif` in a string can end one too early.
    const all = open.at(-1) ?? ["#if"];
    const last = all.at(-1) as string;
    if (!/^#else\b/.test(last)) return { condition: last, words: last };
    // To get into the other half, the condition must not hold, so there is nothing to define.
    const condition = all.at(-2) as string;
    return { condition: `not ${condition}`, words: `the #else of ${condition}` };
  }

  /** The preprocessor directive that a comment is a part of; null if it is before one, or on another line. */
  directiveAt(offset: number): Stretch | null {
    const { start, end } = this.#directives[countWhere(this.#directives, (one) => one.start <= offset) - 1] ?? { start: 0, end: 0 };
    return this.uncommented.indexOf("#", start) < offset && offset < end ? { start, end } : null;
  }

  /** Index of the first piece of code from here on; the length of the text if there is none. */
  nextCode(from: number): number {
    const pattern = /\S|$(?![^])/g;
    pattern.lastIndex = from;
    return (pattern.exec(this.code) as RegExpExecArray).index;
  }

  /** Index just after the last piece of code before this place; 0 if there is none. `blank` is what doesn't count as code. */
  previousCode(before: number, blank = /\s/): number {
    let end = before;
    while (end > 0 && blank.test(this.code.charAt(end - 1))) end--;
    return end;
  }

  position(offset: number): Position {
    const line = countWhere(this.#lineStarts, (start) => start <= offset);
    return { offset, line, column: offset - (this.#lineStarts[line - 1] as number) + 1 };
  }

  startOfLine(line: number): number {
    return this.#lineStarts[line - 1] as number;
  }

  /**
   * Where a text stands within a stretch of the file, not as part of a longer word. The start of the stretch if it is
   * not there as such, for example because it is written over two lines. `after` is what should stand before it on its
   * line, if there is a choice.
   */
  find(range: SourceRange, needle: string, after?: RegExp): Position {
    const text = this.text.slice(range.start, range.end);
    const places = this.#places(text, needle);
    const best = places.find((at) => after?.test(text.slice(text.lastIndexOf("\n", at) + 1, at))) ?? places[0] ?? 0;
    return this.position(range.start + best);
  }

  /** The same, from a line on. That may be a line of another file, when what stood there was copied. */
  findFrom(range: SourceRange, line: number, needle: string): Position {
    return this.find(isLineOf(range, line) ? { ...range, start: Math.max(range.start, this.startOfLine(line)) } : range, needle);
  }

  #places(text: string, needle: string): number[] {
    const places: number[] = [];
    for (let at = text.indexOf(needle); at >= 0 && needle !== ""; at = text.indexOf(needle, at + 1)) {
      const around = text.charAt(at - 1) + needle.charAt(0) + " " + needle.slice(-1) + text.charAt(at + needle.length);
      if (!/^\w\w|\w\w$/.test(around)) places.push(at);
    }
    return places;
  }
}

function blankAll(text: string, ranges: readonly Stretch[]): string {
  const parts: string[] = [];
  let from = 0;
  for (const { start, end } of ranges) {
    parts.push(text.slice(from, start), blank(text.slice(start, end)));
    from = end;
  }
  return parts.join("") + text.slice(from);
}

export const isLineOf = ({ line: first, endLine }: SourceRange, line: number): boolean => first <= line && line <= endLine;

/** Where the text of a comment starts, for problems about the comment as a whole. */
export const startOf = (comment: DocComment): Position => positionAt(comment, 0);
