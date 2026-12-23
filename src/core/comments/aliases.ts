/**
 * Commands that a project defines itself, as with Doxygen's `ALIASES`: `@name` or `@name{a,b}` stands for a text in
 * which `\1` and `\2` are what the braces have. They are replaced before anything else is read, except in code and
 * formulas, so everything that a comment can have can be in them.
 */
import type { Token } from "./commands.ts";
import { type DocComment, positionAt, type Segment } from "./scan.ts";

export type Aliases = Readonly<Record<string, string>>;

/** Where an alias is used, and what is in its braces: null if it has none. */
type Use = Pick<Extract<Token, { type: "alias" }>, "name" | "argument">;
/** Finds commands, as `findCommands` does. `isWhole` for all of a comment, where Markdown can also see indented code. */
type Find = (text: string, isWhole?: boolean) => Token[];

/** How long the text for one use of an alias can get. Some that use each other several times would never end. */
const MAX_LENGTH = 100_000;
/** How much text may be searched for one use: those that are in each other, and can't be replaced, are searched again and again. */
const MAX_SEARCHED = 1_000_000;
/** How deep they can be in each other. More would exhaust the stack. */
const MAX_DEPTH = 100;

/** What one use of an alias still may do. */
interface Budget {
  length: number;
  searched: number;
}

const known = new WeakMap<Aliases, RegExp | null>();

/** Finds what may be one of these commands; null if there are none. */
function patternOf(aliases: Aliases): RegExp | null {
  let pattern = known.get(aliases);
  if (pattern === undefined) {
    const names = Object.keys(aliases);
    pattern = names.length === 0 ? null : new RegExp(`[@\\\\](?:${names.join("|")})(?!\\w)`);
    known.set(aliases, pattern);
  }
  return pattern;
}

/** How many arguments a text needs. */
export const argumentsOf = (text: string): number => Math.max(0, ...Array.from(text.matchAll(/\\([1-9])/g), ([, number]) => Number(number)));

/** Where the brace is that belongs to each `{`, for those that have one. All at once, as a text can have very many. */
export function findBraces(text: string): Map<number, number> {
  const ends = new Map<number, number>();
  const open: number[] = [];
  for (const { 0: sign, index } of text.matchAll(/\\[^]|[{}]/g)) {
    if (sign === "{") open.push(index);
    else if (sign === "}" && open.length > 0) ends.set(open.pop() as number, index);
  }
  return ends;
}

/**
 * As in Doxygen, commas separate arguments, but `\,` does not. If there is only one, all commas belong to it. What is in
 * the braces of an alias in the text belongs to that, and stays as it is. `tokens` are the commands in the text.
 */
export function splitArguments(text: string, count: number, tokens: readonly Token[]): string[] {
  const parts: string[] = [""];
  const add = (piece: string): void => void parts.push(`${parts.pop() as string}${piece}`);
  const read = (piece: string): void => {
    const [first, ...others] = (count === 1 ? [piece] : piece.split(/(?<!\\),/)).map((part) => part.replace(/\\([,{}])/g, "$1"));
    add(first as string);
    parts.push(...others);
  };
  let from = 0;
  for (const { type, start, end } of tokens) {
    if (type !== "alias") continue;
    read(text.slice(from, start));
    add(text.slice(start, end));
    from = end;
  }
  read(text.slice(from));
  return parts.map((part) => part.trim());
}

/**
 * Replaces the aliases in a comment. Everything that stands in for one is where that was in the file. One that can't be
 * replaced stays, and `findCommands` reports it.
 */
export function expandAliases(comment: DocComment, aliases: Aliases, find: Find): DocComment {
  const pattern = patternOf(aliases);
  if (!pattern?.test(comment.text)) return comment;

  /** Null if it can't be done. `active` are those that this text comes from, which therefore can't be in it. */
  const replace = ({ name, argument }: Use, active: readonly string[], left: Budget, depth: number): string | null => {
    // Then nothing of all this is replaced.
    if (depth > MAX_DEPTH) left.length = -1;
    if (left.length < 0 || left.searched < 0 || active.includes(name)) return null;
    const body = aliases[name] as string;
    const count = argumentsOf(body);
    const values = argument === null ? [] : splitArguments(argument, count, find(argument));
    if (values.length !== count) return null;
    const own = values.map((value) => expand(value, active, left, depth));
    const text = body.replace(/\\([1-9])/g, (_, number: string) => own[Number(number) - 1] as string);
    left.length -= text.length;
    if (left.length < 0) return null;
    const made = expand(text, [...active, name], left, depth);
    return left.length < 0 || left.searched < 0 ? null : made;
  };
  const expand = (source: string, active: readonly string[], left: Budget, depth: number): string => {
    if (!pattern.test(source)) return source;
    left.searched -= source.length;
    let result = "";
    let from = 0;
    for (const token of find(source)) {
      if (token.type !== "alias") continue;
      result += source.slice(from, token.start) + (replace(token, active, left, depth + 1) ?? source.slice(token.start, token.end));
      from = token.end;
    }
    return result + source.slice(from);
  };

  const segments: Segment[] = [];
  let text = "";
  let from = 0;
  /** Adds a part of the comment as it is. */
  const keep = (end: number): void => {
    segments.push({ at: text.length, ...positionAt(comment, from) });
    for (const segment of comment.segments) if (segment.at > from && segment.at < end) segments.push({ ...segment, at: segment.at - from + text.length });
    text += comment.text.slice(from, end);
    from = end;
  };
  for (const token of find(comment.text, true)) {
    if (token.type !== "alias") continue;
    const made = replace(token, [], { length: MAX_LENGTH, searched: MAX_SEARCHED }, 0);
    if (made === null) continue;
    keep(token.start);
    segments.push({ at: text.length, ...positionAt(comment, token.start), isFixed: true });
    text += made;
    from = token.end;
  }
  keep(comment.text.length);
  return { ...comment, text, segments };
}
