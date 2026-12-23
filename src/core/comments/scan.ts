/**
 * Finds all comments in a C++ file and removes the decoration from the documentation comments, while keeping
 * track of where each character came from.
 *
 * It reads the file as C++ tokens, but only as far as needed to tell comments from strings, character
 * literals and numbers such as `1'000`.
 */
import type { SourceRange } from "../raw.ts";

/** A place in a file. `offset` is a UTF-16 index; line and column count from 1, columns also in UTF-16 units. */
export interface Position {
  offset: number;
  line: number;
  column: number;
}

/** From index `at` of `DocComment.text` up to the next segment, the text stands on one line from `offset` on. */
export interface Segment extends Position {
  at: number;
  /** All of it is at that one place, because it stands in for something there. */
  isFixed?: true;
}

interface CommentPlace {
  range: SourceRange;
  /** Index just after the last piece of code before the comment; null if there is none. */
  codeBefore: number | null;
  /** Index of the first piece of code after the comment; null if there is none. */
  codeAfter: number | null;
}

/** `//@` stands for the markers `//@{` and `//@}`, and `/*@` for the same in a block comment. */
export type DocStyle = "///" | "//!" | "//@" | "/**" | "/*!" | "/*@";

export interface DocComment extends CommentPlace {
  kind: "doc";
  /** How it starts. */
  style: DocStyle;
  /** Starts with `///<`, `//!<`, `/**<` or `/*!<`, so it documents the declaration before it. */
  trailing: boolean;
  /** The text without comment marks and indentation. Lines end with `\n`. */
  text: string;
  /** In order of `at`. There is always one that starts at 0. */
  segments: Segment[];
}

export interface OrdinaryComment extends CommentPlace {
  kind: "ordinary";
  style: "//" | "/*";
}

export type Comment = DocComment | OrdinaryComment;

/** How many items at the start of a list fulfil a condition that none of the items after them fulfils. */
export function countWhere<T>(list: readonly T[], condition: (item: T) => boolean): number {
  let [low, high] = [0, list.length];
  while (low < high) {
    const middle = (low + high) >> 1;
    if (condition(list[middle] as T)) low = middle + 1;
    else high = middle;
  }
  return low;
}

/** Where each line of a text starts. */
export const startsOfLines = (text: string): number[] => [0, ...Array.from(text.matchAll(/\n/g), ({ index }) => index + 1)];

/** The place of an index in a file. */
export function positionIn(text: string, offset: number): Position {
  const before = text.slice(0, offset);
  return { offset, line: before.split("\n").length, column: offset - before.lastIndexOf("\n") };
}

/** Where a character of the comment's text stands in the file. `at` may also be the end of the text. */
export function positionAt(comment: DocComment, at: number): Position {
  const { segments } = comment;
  const segment = segments[countWhere(segments, (candidate) => candidate.at <= at) - 1] as Segment;
  const delta = segment.isFixed ? 0 : at - segment.at;
  return { offset: segment.offset + delta, line: segment.line, column: segment.column + delta };
}

/**
 * One token, except that comments and raw strings go on after it. Strings and characters without an end stop at
 * the end of the line, because apostrophes also appear in `#error` lines and in code that the preprocessor skips.
 */
const TOKEN = new RegExp(
  [
    String.raw`(?<space>\s+)`,
    String.raw`(?<comment>\/[/*])`,
    // The name of a header may contain anything, such as `<sys//types.h>`.
    String.raw`#[ \t]*include[ \t]*<[^>\n]*>`,
    String.raw`(?:u8|[uUL])?R"(?<raw>[^()\\\s"]{0,16})\(`,
    // Written so that a very long string, such as an embedded file, does not exhaust the memory for the search.
    String.raw`"[^"\\\n]*(?:\\(?:\r\n|[^])[^"\\\n]*)*"?`,
    String.raw`'[^'\\\n]*(?:\\(?:\r\n|[^])[^'\\\n]*)*'?`,
    // Numbers, with digit separators.
    String.raw`\.?\d[\w.]*(?:(?:(?<=[eEpP])[+-]|'(?=\w))[\w.]*)*`,
    // Names, so that the `R` in `FOOR"..."` does not start a raw string.
    String.raw`[\p{L}\p{N}_$]+`,
    String.raw`[^]`,
  ].join("|"),
  "uy",
);

const LINE_MARK = /^(?:\/\/[/!](?!\/)<?|\/\/(?=@[{}]))/;
const BLOCK_MARK = /^(?:\/\*(?:!|\*(?![*/]))<?|\/\*(?=@[{}]))/;

/** A piece of a comment's text that stands on one line of the file. */
interface Piece extends Position {
  text: string;
}

/** One line of a comment's text. It has several pieces when a `//` comment goes on after a backslash. */
type Line = [Piece, ...Piece[]];

/** A documentation comment that the next line may still go on with. */
interface Draft {
  comment: DocComment;
  lines: Line[];
  /** Column of its last `///`. */
  column: number;
  /** Stands after code or documents what is before it, so that only a comment right below goes on with it. */
  aligned: boolean;
}

/** Finds the comments, in order. Documentation comments on consecutive lines (`///`) are one comment. */
export function scanComments(file: string, text: string): Comment[] {
  const lineStarts = startsOfLines(text);
  const comments: Comment[] = [];
  const drafts: Draft[] = [];
  /** Comments that no code has followed yet. */
  let waiting: Comment[] = [];
  let open: Draft | null = null;
  let codeBefore: number | null = null;
  let line = 1;

  /** Never asked for an earlier line than before. */
  const place = (offset: number): Position => {
    while (line < lineStarts.length && (lineStarts[line] as number) <= offset) line++;
    return { offset, line, column: offset - (lineStarts[line - 1] as number) + 1 };
  };

  for (let at = 0; at < text.length; ) {
    TOKEN.lastIndex = at;
    const { groups } = TOKEN.exec(text) as RegExpExecArray;
    const { space, comment: opening, raw } = groups as Record<string, string | undefined>;
    let end = TOKEN.lastIndex;
    if (opening !== undefined) {
      const isLine = opening === "//";
      end = isLine ? endOfLineComment(text, at) : endAfter(text, "*/", end);
      const start = place(at);
      const source = text.slice(at, end);
      const mark = (isLine ? LINE_MARK : BLOCK_MARK).exec(source)?.[0];
      let lines: Line[] = [];
      if (mark !== undefined) {
        const body = { ...start, offset: at + mark.length, column: start.column + mark.length };
        lines = isLine ? lineText(text, body, end, place) : blockText(text, body, end, place);
      }
      const range = { file, start: at, end, line: start.line, column: start.column, endLine: place(end).line };
      const around = { range, codeBefore, codeAfter: null };

      if (mark === undefined) {
        const comment: OrdinaryComment = { kind: "ordinary", style: opening as "//" | "/*", ...around };
        comments.push(comment);
        waiting.push(comment);
        open = null;
      } else if (open && isLine && mark !== "//" && continues(open, range, mark.endsWith("<"))) {
        open.lines.push(...lines);
        Object.assign(open.comment.range, { end, endLine: range.endLine });
        open.column = range.column;
      } else {
        const style = source.slice(0, 3) as DocStyle;
        const trailing = mark.endsWith("<");
        const comment: DocComment = { kind: "doc", style, trailing, text: "", segments: [], ...around };
        const afterCode = codeBefore !== null && codeBefore > at - range.column;
        const draft = { comment, lines, column: range.column, aligned: trailing || afterCode };
        comments.push(comment);
        waiting.push(comment);
        drafts.push(draft);
        open = isLine && style !== "//@" ? draft : null;
      }
    } else if (space === undefined) {
      if (raw !== undefined) end = endAfter(text, `)${raw}"`, end);
      for (const comment of waiting) comment.codeAfter = at;
      waiting = [];
      open = null;
      codeBefore = end;
    }
    at = end;
  }
  for (const { comment, lines } of drafts) setText(comment, lines);
  return comments;
}

function endAfter(text: string, close: string, from: number): number {
  const found = text.indexOf(close, from);
  return found < 0 ? text.length : found + close.length;
}

/**
 * Whether a `///` line goes on with the comment above it. As in Doxygen, a comment after code is only continued
 * by one right below it, give or take a column. Otherwise the line is about the next declaration.
 *
 * ```cpp
 * int a; ///< About a,
 *        /// still about a.
 * int b; ///< About b.
 * /// About c.
 * int c;
 * ```
 */
function continues({ comment, column, aligned }: Draft, next: SourceRange, trailing: boolean): boolean {
  if (next.line !== comment.range.endLine + 1) return false;
  return !aligned || (comment.trailing && trailing) || next.column === column || next.column === column + 1;
}

/** Whether a line starts with `///` or `//!`. */
const DOC_LINE = /[ \t]*\/\/[/!](?!\/)/y;

/**
 * The end of a `//` comment, without the line break. After a backslash, the next line belongs to it too. But when
 * a documentation comment goes on with another `///`, that is a line of its own: a line of a formula may well end
 * with `\\`.
 */
function endOfLineComment(text: string, start: number): number {
  const isDocLine = (at: number): boolean => {
    DOC_LINE.lastIndex = at;
    return DOC_LINE.test(text);
  };
  const isDoc = isDocLine(start);
  for (let from = start; ; ) {
    const lineFeed = text.indexOf("\n", from);
    if (lineFeed < 0) return text.length;
    const end = text[lineFeed - 1] === "\r" ? lineFeed - 1 : lineFeed;
    if (text[end - 1] !== "\\" || (isDoc && isDocLine(lineFeed + 1))) return end;
    from = lineFeed + 1;
  }
}

type Place = (offset: number) => Position;

/** The text of one `///` line. */
function lineText(text: string, start: Position, end: number, place: Place): [Line] {
  let { offset } = start;
  // Every other part is a backslash with its line break.
  const pieces = text.slice(offset, end).split(/(\\\r?\n)/).map((part) => {
    const piece = { ...place(offset), text: part };
    offset += part.length;
    return piece;
  });
  return [pieces.filter((_, index) => index % 2 === 0) as Line];
}

/** The lines of a block comment, without the stars at their start if it has those. */
function blockText(text: string, start: Position, end: number, place: Place): Line[] {
  const body = text
    .slice(start.offset, end)
    .replace(/\*\/$/, "")
    // More stars at the end, as in `**/`.
    .replace(/(^|\s)\*+$/, "$1");
  const sources = body.split("\n");
  // Without stars at the start of the lines, a star starts a list item or bold text.
  const star = /^[ \t]*\*(?!\*\S)/.exec(sources[1] ?? "")?.[0];
  const decoration = star === undefined ? /^/ : new RegExp(`^(?:[ \\t]*(?:\\*+(?=\\s|$)|\\*)|[ \\t]{0,${star.length}})`);
  let { offset } = start;
  return sources.map((source, index) => {
    const { length } = ((index === 0 ? /^[ \t]*/ : decoration).exec(source) as RegExpExecArray)[0];
    const piece = { ...place(offset + length), text: source.slice(length).replace(/\r$/, "") };
    offset += source.length + 1;
    return [piece];
  });
}

/** Joins the lines, without the indentation that they share. */
function setText(comment: DocComment, lines: Line[]): void {
  const isBlank = (line: Line) => line.every(({ text }) => text.trim() === "");
  const isBlock = comment.style.startsWith("/*");
  // The first line of a block comment has lost its indentation, so it says nothing about the others.
  const indented = lines.filter((line, index) => !isBlank(line) && (index > 0 || !isBlock));
  let indentation: string | null = null;
  for (const [{ text }] of indented) {
    const own = (/^[ \t]*/.exec(text) as RegExpExecArray)[0];
    let length = 0;
    while (length < own.length && (indentation === null || own[length] === indentation[length])) length++;
    indentation = own.slice(0, length);
  }
  const remove = indentation?.length ?? 0;

  let text = "";
  lines.forEach((line, index) => {
    if (index > 0) text += "\n";
    line.forEach((piece, part) => {
      const skip = part > 0 || (index === 0 && isBlock) ? 0 : isBlank(line) ? piece.text.length : remove;
      comment.segments.push({ at: text.length, offset: piece.offset + skip, line: piece.line, column: piece.column + skip });
      text += piece.text.slice(skip);
    });
  });
  comment.text = text;
}
