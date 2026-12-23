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
/** Finds commands, as `findCommands` does. */
type Find = (text: string) => Token[];

/** How long the text for one use of an alias can get. Some that use each other several times would never end. */
const MAX_LENGTH = 100_000;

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

/** As in Doxygen, commas separate arguments, but `\,` does not. If there is only one, all commas belong to it. */
export function splitArguments(text: string, count: number): string[] {
  const parts = count === 1 ? [text] : text.split(/(?<!\\),/);
  return parts.map((part) => part.replace(/\\([,{}])/g, "$1").trim());
}

/**
 * Replaces the aliases in a comment. Everything that stands in for one is where that was in the file. One that can't be
 * replaced stays, and `findCommands` reports it.
 */
export function expandAliases(comment: DocComment, aliases: Aliases, find: Find): DocComment {
  const pattern = patternOf(aliases);
  if (!pattern?.test(comment.text)) return comment;

  /** Null if it can't be done. `active` are those that this text comes from, which therefore can't be in it. */
  const replace = ({ name, argument }: Use, active: readonly string[], left: { length: number }): string | null => {
    const body = aliases[name] as string;
    const count = argumentsOf(body);
    const values = argument === null ? [] : splitArguments(argument, count);
    if (values.length !== count || active.includes(name)) return null;
    const own = values.map((value) => expand(value, active, left));
    const text = body.replace(/\\([1-9])/g, (_, number: string) => own[Number(number) - 1] as string);
    left.length -= text.length;
    return left.length < 0 ? null : expand(text, [...active, name], left);
  };
  const expand = (source: string, active: readonly string[], left: { length: number }): string => {
    if (!pattern.test(source)) return source;
    let result = "";
    let from = 0;
    for (const token of find(source)) {
      if (token.type !== "alias") continue;
      result += source.slice(from, token.start) + (replace(token, active, left) ?? source.slice(token.start, token.end));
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
  for (const token of find(comment.text)) {
    if (token.type !== "alias") continue;
    const made = replace(token, [], { length: MAX_LENGTH });
    if (made === null) continue;
    keep(token.start);
    segments.push({ at: text.length, ...positionAt(comment, token.start), isFixed: true });
    text += made;
    from = token.end;
  }
  keep(comment.text.length);
  return { ...comment, text, segments };
}
