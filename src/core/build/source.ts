/** One file: its comments, and what is code when comments, directives and skipped lines are taken away. */
import { type Comment, type DocComment, type Position, positionAt, scanComments, startsOfLines, countWhere } from "../comments/scan.ts";
import type { RawFile, SourceRange } from "../raw.ts";

/** Replaces a stretch by spaces, so that all offsets stay the same. */
const blank = (text: string): string => text.replace(/[^\n]/g, " ");

const DIRECTIVE = /^[ \t]*#(?:\\\r?\n|[^\n])*/gm;

export class SourceText {
  readonly path: string;
  readonly text: string;
  readonly include: string | null;
  /** Documentation comments that the preprocessor did not skip. */
  readonly comments: DocComment[];
  readonly skipped: { startLine: number; endLine: number; comments: DocComment[] }[];
  /** The text with spaces in place of comments. */
  readonly uncommented: string;
  /** The text with spaces in place of comments, directives and what the preprocessor skipped. */
  readonly code: string;
  readonly #lineStarts: number[];

  constructor({ path, text, include, skipped }: RawFile) {
    this.path = path;
    this.text = text;
    this.include = include;
    this.#lineStarts = startsOfLines(text);
    const comments = scanComments(path, text);
    this.uncommented = blankAll(text, comments.map(({ range }) => range));
    const lines = skipped.map(({ startLine, endLine }) => ({
      start: this.#lineStarts[startLine - 1] as number, end: this.#lineStarts[endLine] ?? text.length,
    }));
    this.code = blankAll(this.uncommented, lines).replace(DIRECTIVE, blank);
    const docs = comments.filter((comment: Comment) => comment.kind === "doc");
    this.skipped = skipped.map((range) => ({
      ...range, comments: docs.filter(({ range: { line } }) => range.startLine <= line && line <= range.endLine),
    }));
    const hidden = new Set(this.skipped.flatMap((range) => range.comments));
    this.comments = docs.filter((comment) => !hidden.has(comment));
  }

  /** Index of the first piece of code from here on; the length of the text if there is none. */
  nextCode(from: number): number {
    const pattern = /\S|$(?![^])/g;
    pattern.lastIndex = from;
    return (pattern.exec(this.code) as RegExpExecArray).index;
  }

  /** Index just after the last piece of code before this place; 0 if there is none. */
  previousCode(before: number): number {
    return this.code.slice(0, before).trimEnd().length;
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

  #places(text: string, needle: string): number[] {
    const places: number[] = [];
    for (let at = text.indexOf(needle); at >= 0 && needle !== ""; at = text.indexOf(needle, at + 1)) {
      const around = text.charAt(at - 1) + needle.charAt(0) + " " + needle.slice(-1) + text.charAt(at + needle.length);
      if (!/^\w\w|\w\w$/.test(around)) places.push(at);
    }
    return places;
  }
}

function blankAll(text: string, ranges: readonly { start: number; end: number }[]): string {
  const parts: string[] = [];
  let from = 0;
  for (const { start, end } of ranges) {
    parts.push(text.slice(from, start), blank(text.slice(start, end)));
    from = end;
  }
  return parts.join("") + text.slice(from);
}

/** Where the text of a comment starts, for problems about the comment as a whole. */
export const startOf = (comment: DocComment): Position => positionAt(comment, 0);
