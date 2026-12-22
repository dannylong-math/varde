/**
 * Decides where a signature may start a new line. Only the lines change, never the text: joined together, the
 * tokens of all lines are the tokens of the signature again. If the brackets confuse this code, the worst that can
 * happen is a line break in an odd place.
 */
import type { Token } from "../core/raw.ts";

export interface Line {
  /** Steps of indentation. */
  indent: number;
  /**
   * `always`: starts a new line everywhere. `narrow`: only where the whole signature does not fit on one line, as
   * on a phone. The first line has no choice.
   */
  break: "always" | "narrow";
  tokens: Token[];
}

/** Longer than this and the parts of a declaration get a line each, also on wide screens. */
const WIDE = 68;
/** Shorter than this and a declaration stays on one line, also on a phone. */
const NARROW = 34;

interface Group {
  /** Strings and characters are groups too, because brackets and commas in them don't count. */
  kind: "(" | "[" | "{" | "<" | "literal";
  open: number;
  /** Position of the closing bracket. */
  close: number;
  parent: Group | null;
}

const CLOSING: Record<string, Group["kind"]> = { ")": "(", "]": "[", "}": "{", ">": "<" };

function readGroups(text: string): Group[] {
  const groups: Group[] = [];
  const stack: Group[] = [];
  for (let i = 0; i < text.length; i++) {
    const char = text.charAt(i);
    const isLiteral = char === '"' || (char === "'" && !/\w/.test(text.charAt(i - 1)));
    const last = stack.at(-1);
    if (isLiteral) {
      const open = i;
      for (i++; i < text.length && text[i] !== char; i++) if (text[i] === "\\") i++;
      groups.push({ kind: "literal", open, close: i, parent: last ?? null });
      continue;
    }
    const opens =
      char === "(" || char === "[" || char === "{" ||
      // `<` is a bracket right after a name, and an operator after a space.
      (char === "<" && (/\w/.test(text.charAt(i - 1)) || /template $/.test(text.slice(0, i))) && !/operator$/.test(text.slice(0, i)));
    if (opens) {
      const group: Group = { kind: char, open: i, close: text.length, parent: last ?? null };
      groups.push(group);
      stack.push(group);
    } else if (char in CLOSING) {
      if (char === ">" && (last?.kind !== "<" || text[i - 1] === "-")) continue;
      // A `<` that is still open here was an operator after all.
      while (stack.length > 0 && stack.at(-1)?.kind !== CLOSING[char]) stack.pop();
      const group = stack.pop();
      if (group) group.close = i;
    }
  }
  return groups;
}

/** Positions in `[start, end)` where `text` matches and that are inside `parent` but in no bracket within it. */
function find(text: string, groups: Group[], pattern: RegExp, start: number, end: number, parent: Group | null): number[] {
  const nested = groups.filter((group) => group.parent === parent);
  return [...text.matchAll(pattern)]
    .map((match) => match.index)
    .filter((at) => at >= start && at < end && !nested.some((group) => group.open < at && at <= group.close));
}

interface Break {
  at: number;
  indent: number;
  break: Line["break"];
}

function findBreaks(text: string, nameEnd: number, constraints: string[]): Break[] {
  const groups = readGroups(text);
  const breaks: Break[] = [];
  const add = (at: number, indent: number, kind: Line["break"] = "always") => {
    if (at > 0 && at < text.length) breaks.push({ at, indent, break: kind });
  };
  const kindFor = (length: number): Line["break"] | null =>
    length > WIDE ? "always" : length > NARROW ? "narrow" : null;
  /** The position after `at` and the spaces that follow it. */
  const after = (at: number) => at + (/^\s*/.exec(text.slice(at))?.[0].length ?? 0);

  /** A line for each parameter. */
  const splitList = (group: Group, indent: number, kind: Line["break"]) => {
    if (text.slice(group.open + 1, group.close).trim() === "") return;
    add(group.open + 1, indent + 1, kind);
    for (const comma of find(text, groups, /,/g, group.open + 1, group.close, group)) add(after(comma + 1), indent + 1, kind);
    add(group.close, indent, kind);
  };

  // Template headers, each on its own line, with their requires clause.
  let start = 0;
  for (;;) {
    const header = /^template\s*/.exec(text.slice(start));
    const group = header && groups.find(({ open, kind }) => kind === "<" && open === start + header[0].length);
    if (!group) break;
    start = after(group.close + 1);
    add(start, 0);
    const clause = constraints.find((constraint) => text.startsWith(`requires ${constraint}`, start));
    if (clause !== undefined) {
      start = after(start + "requires ".length + clause.length);
      add(start, 0);
    }
  }

  // A definition, as of a concept or an alias, or an initialiser.
  const equals = find(text, groups, /(?<![=!<>])=(?!=)/g, Math.max(start, nameEnd), text.length, null)[0];
  const isDeletedOrDefault = equals !== undefined && /^=\s*(default|delete|0)\b/.test(text.slice(equals));
  if (equals !== undefined && !isDeletedOrDefault) {
    const body = after(equals + 1);
    const block = groups.find(({ kind, open, parent }) => kind === "{" && parent === null && open > body);
    const kind = kindFor((block ? block.open : text.length) - start);
    // `concept C = requires(...) {` needs no line of its own for what comes after the `=`.
    const isRequires = /^requires\s*[({]/.test(text.slice(body));
    const operators = find(text, groups, /&&|\|\|/g, body, block?.open ?? text.length, null);
    if (kind && !(isRequires && operators.length === 0) && (operators.length > 0 || block || text.length - start > WIDE)) {
      add(body, 1, kind);
      for (const at of operators) add(at, 1, kind);
    }
    if (block) {
      const indent = kind && !(isRequires && operators.length === 0) ? 1 : 0;
      const params = groups.find((group) => group.kind === "(" && group.parent === null && group.open > body);
      if (params && params.close < block.open && kind) splitList(params, indent, kind);
      const ends = find(text, groups, /;/g, block.open, block.close, block);
      if (ends.length > 0) {
        add(after(block.open + 1), indent + 1);
        let item = after(block.open + 1);
        for (const end of ends) {
          const arrow = find(text, groups, /->/g, item, end, block)[0];
          if (arrow !== undefined) add(arrow, indent + 2, kindFor(end - item) ?? "narrow");
          item = after(end + 1);
          if (item < block.close) add(item, indent + 1);
        }
        add(block.close, indent);
      }
    }
    return breaks;
  }

  const trailing = find(text, groups, /\brequires\b/g, Math.max(start, nameEnd), text.length, null)[0];
  if (trailing !== undefined) add(trailing, 1, kindFor(text.length - start) ?? "narrow");
  const kind = kindFor((trailing ?? text.length) - start);
  if (!kind) return breaks;

  const params = groups.find((group) => group.kind === "(" && group.parent === null && group.open >= nameEnd);
  if (params) {
    splitList(params, 0, kind);
    return breaks;
  }
  // The base classes of a class.
  const colon = find(text, groups, /(?<!:):(?!:)/g, nameEnd, text.length, null)[0];
  if (colon !== undefined) {
    add(colon, 1, kind);
    for (const comma of find(text, groups, /,/g, colon, text.length, null)) add(after(comma + 1), 2, kind);
  }
  return breaks;
}

/** Splits a signature into lines. `id` is the declaration's own id, by which its name is found. */
export function layoutSignature(signature: Token[], id: string | null = null, constraints: Token[][] = []): Line[] {
  const join = (tokens: Token[]) => tokens.map((token) => token.text).join("");
  const text = join(signature);
  const own = signature.findIndex((token) => token.kind === "symbol" && token.target === id);
  const breaks = findBreaks(text, join(signature.slice(0, own + 1)).length, constraints.map((tokens) => join(tokens).trim()))
    .sort((a, b) => a.at - b.at)
    .filter(({ at }, index, all) => all[index - 1]?.at !== at);

  const lines: Line[] = [{ indent: 0, break: "always", tokens: [] }];
  let position = 0;
  for (const token of signature) {
    let rest = token.text;
    while (rest !== "") {
      const next = breaks[lines.length - 1];
      const length = next && next.at < position + rest.length ? next.at - position : rest.length;
      if (length > 0) lines.at(-1)?.tokens.push({ ...token, text: rest.slice(0, length) });
      position += length;
      rest = rest.slice(length);
      if (next && next.at === position) lines.push({ indent: next.indent, break: next.break, tokens: [] });
    }
  }
  return lines;
}
