/**
 * Finds the commands in the text of a comment: SPEC.md section 7.6, and nothing else. Markdown is left alone here,
 * except that commands inside code are not commands.
 */
import type { Block, DocParam, Inline, NoteKind, RuleName, SymbolRef } from "../model.ts";

/** A stretch of the comment's text. */
export interface Span {
  start: number;
  end: number;
}

/** A command whose text goes on after it: usually up to a blank line. */
export type Section =
  | { type: "brief" | "details" | "return" }
  | { type: "param" | "tparam"; names: string[]; direction: DocParam["direction"] }
  | { type: "retval" | "throws"; name: string }
  /** For `par`, the rest of the line is its title. */
  | { type: "note"; kind: NoteKind };

export type CopyKind = "copydoc" | "copybrief" | "copydetails";

/** A command about the comment as a whole. */
export type Structure =
  | { type: "group"; command: "defgroup" | "addtogroup"; id: string; title: string }
  | { type: "name"; title: string }
  | { type: "file" | "namespace"; name: string }
  | { type: "ingroup"; ids: string[] }
  | { type: "copy"; kind: CopyKind; ref: SymbolRef }
  | { type: "internal" | "open" | "close" };

/** Something that takes a place in the text, and that Markdown must not look into. */
export type Item = { display: "inline"; value: Inline } | { display: "block"; value: Block };

type TokenContent =
  | { type: "item"; item: Item }
  | { type: "section"; section: Section }
  | { type: "structure"; structure: Structure }
  /** Code or an HTML comment, for Markdown to read. */
  | { type: "protected" };

export type Token = Span & TokenContent;

export interface Mistake {
  rule: RuleName;
  message: string;
  suggestion: string | null;
  /** Index in the comment's text. */
  at: number;
}

/** `returns` and the like are Doxygen's other names for the same commands. */
const SYNONYMS = new Map([
  ["returns", "return"], ["result", "return"], ["throw", "throws"], ["exception", "throws"], ["sa", "see"], ["remarks", "remark"],
  ["short", "brief"],
]);
const NOTES = [
  "note", "warning", "attention", "remark", "deprecated", "since", "todo", "see", "par", "pre", "post", "invariant",
] as const satisfies NoteKind[];
const COMMANDS = [
  ...NOTES, "brief", "details", "param", "tparam", "return", "retval", "throws", "defgroup", "addtogroup", "ingroup",
  "name", "file", "namespace", "anchor", "ref", "internal", "code", "endcode", "snippet", "verbatim", "endverbatim",
  "c", "p", "copydoc", "copybrief", "copydetails",
];

/** What may be a command, or keep something else from being one. */
const START = new RegExp(
  [
    // A fence, possibly in a list or a quote.
    "^[ \\t]*(?:(?:[-*+]|\\d{1,9}[.)]|>)[ \\t]+)*(?<fence>`{3,}(?![^\\n]*`)|~{3,})",
    "(?<ticks>`+)",
    "(?<html><!--)",
    // `@@` stands for `@`. After a backslash, Markdown takes punctuation as it is.
    "(?<at>@@)",
    "\\\\[!-/:-@[-`|~]",
    // Sätteri drops the first and changes the second.
    "(?<odd>[\\uFEFF\\p{Cs}])",
    "[@\\\\]f(?<formula>[$[{])",
    // Not in the middle of words, addresses and paths.
    "(?<![\\p{L}\\p{N}_./:])[@\\\\](?<command>[{}]|f[\\]}]|[a-zA-Z]\\w*)",
  ].join("|"),
  "gmu",
);

/** The name of a group or an anchor. */
const LABEL = "[\\p{L}\\p{N}_-]+";
const PATTERNS = {
  /** The next word, perhaps on the next line. It goes on after spaces that are in parentheses. */
  word: new RegExp(`[ \\t]*\\n?[ \\t]*("[^"\\n]*"|(?:[^\\s()]|\\([^()\\n]*\\))+)`, "uy"),
  label: new RegExp(`[ \\t]+(${LABEL})`, "uy"),
  labels: new RegExp(`[ \\t]+(${LABEL}(?:[ \\t]+${LABEL})*)`, "uy"),
  argument: /[ \t]+(\S+)/y,
  /** Names between commas. After `[in]` there may be no space. */
  arguments: /(?:[ \t]+|(?<=\]))([^\s,]+(?:[ \t]*,[ \t]*[^\s,]+)*)/y,
  direction: /[ \t]*\[([^\]\n]*)\]/y,
  braces: /\{([^}\n]*)\}/y,
  quoted: /[ \t]*"([^"\n]*)"/y,
  line: /([^\n]*)/y,
};

/** Whether a text can be the name of a symbol, such as `a::B`, `f(int)` or `~B`. */
export function isSymbolName(text: string): boolean {
  return /^(?:::)?(?:[\p{L}_][\p{L}\p{N}_]*(?:<[^<>()]*>)?::)*(?:operator *(?:\(\)|[^\s\w()]+)|~?[\p{L}_][\p{L}\p{N}_]*(?:<[^<>()]*>)?)(?:\([^()]*\))?$/u.test(text);
}

export const pending = (query: string): SymbolRef => ({ query, target: null, status: "pending" });

/** Finds the commands, in order. `code` is where Markdown sees code. */
export function findCommands(text: string, code: readonly Span[] = []): { tokens: Token[]; mistakes: Mistake[] } {
  const tokens: Token[] = [];
  const mistakes: Mistake[] = [];
  let pos = 0;

  const take = (pattern: RegExp): string | null => {
    pattern.lastIndex = pos;
    const match = pattern.exec(text);
    if (match) pos = pattern.lastIndex;
    return match?.[1] ?? null;
  };
  /** Goes past the next match and returns what is before it; null if there is none. */
  const takeUntil = (pattern: RegExp): string | null => {
    pattern.lastIndex = pos;
    const match = pattern.exec(text);
    if (!match) return null;
    const before = text.slice(pos, match.index);
    pos = pattern.lastIndex;
    return before;
  };

  for (;;) {
    START.lastIndex = pos;
    const match = START.exec(text);
    if (!match) return { tokens, mistakes };
    const start = match.index;
    const inside = code.find((span) => span.start <= start && start < span.end);
    if (inside) {
      pos = inside.end;
      tokens.push({ type: "protected", start: inside.start, end: pos });
      continue;
    }
    pos = START.lastIndex;
    const { fence, ticks, html, at, odd, formula, command } = match.groups as Record<string, string | undefined>;
    const inline = (value: Inline): TokenContent => ({ type: "item", item: { display: "inline", value } });
    const block = (value: Block): TokenContent => ({ type: "item", item: { display: "block", value } });
    const section = (section: Section): TokenContent => ({ type: "section", section });
    const structure = (structure: Structure): TokenContent => ({ type: "structure", structure });
    /** Keeps the command as written and reports it. */
    const reject = (rule: RuleName, message: string, suggestion: string | null): TokenContent => {
      pos = start + match[0].length;
      mistakes.push({ rule, message, suggestion, at: start });
      return inline({ type: "unknown-command", text: match[0] });
    };
    const malformed = (expected: string) => reject("malformed-command", `${match[0]} needs ${expected}`, null);

    /** The rest of the text, reported because the end of the command is missing. */
    const unfinished = (name: string): string => {
      mistakes.push({ rule: "malformed-command", message: `@${name} needs an @end${name}`, suggestion: null, at: start });
      const rest = text.slice(pos);
      pos = text.length;
      return rest;
    };
    const readCommand = (name: string): TokenContent => {
      switch (name) {
        case "{":
          return structure({ type: "open" });
        case "}":
          return structure({ type: "close" });
        case "brief":
        case "details":
        case "return":
          return section({ type: name });
        case "param":
        case "tparam": {
          const written = name === "param" ? take(PATTERNS.direction) : null;
          const direction = written === null ? null : DIRECTIONS.get(written.replace(/\s/g, ""));
          if (direction === undefined) return malformed("[in], [out] or [in,out] as the direction");
          const names = take(PATTERNS.arguments);
          if (names === null) return malformed("the name of a parameter");
          return section({ type: name, names: names.split(",").map((one) => one.trim()), direction });
        }
        case "retval":
        case "throws": {
          const argument = take(PATTERNS.argument);
          if (argument === null) return malformed(name === "retval" ? "a value" : "the type of an exception");
          return section({ type: name, name: argument });
        }
        case "defgroup":
        case "addtogroup": {
          const id = take(PATTERNS.label);
          if (id === null) return malformed("the name of a group");
          return structure({ type: "group", command: name, id, title: (take(PATTERNS.line) as string).trim() });
        }
        case "ingroup": {
          const ids = take(PATTERNS.labels);
          if (ids === null) return malformed("the name of a group");
          return structure({ type: name, ids: ids.split(/[ \t]+/) });
        }
        case "name":
          return structure({ type: name, title: (take(PATTERNS.line) as string).trim() });
        case "file":
          return structure({ type: name, name: take(PATTERNS.argument) ?? "" });
        case "namespace": {
          const argument = take(PATTERNS.argument);
          if (argument === null) return malformed("the name of a namespace");
          return structure({ type: name, name: argument });
        }
        case "internal":
          return structure({ type: name });
        case "copydoc":
        case "copybrief":
        case "copydetails": {
          const target = takeWord();
          if (target === null) return malformed("the name of a symbol");
          return structure({ type: "copy", kind: name, ref: pending(target) });
        }
        case "anchor": {
          const id = take(PATTERNS.label);
          if (id === null) return malformed("a name");
          return inline({ type: "anchor", id });
        }
        case "ref": {
          const target = takeWord();
          if (target === null) return malformed("the name of a symbol");
          const label = take(PATTERNS.quoted) ?? target;
          return inline({ type: "symbol", ref: pending(target), children: [{ type: "text", text: label }] });
        }
        case "c":
        case "p": {
          const word = takeWord();
          if (word === null) return malformed("a word");
          // `@p` names a parameter, and those are never links.
          return inline({ type: "code", text: word, ref: name === "c" && isSymbolName(word) ? pending(word) : null });
        }
        case "code": {
          const lang = take(PATTERNS.braces);
          // As in Doxygen, code without an end goes on to the end of the comment.
          const body = takeUntil(/[@\\]endcode(?!\w)/g) ?? unfinished(name);
          return block({ type: "code", lang: lang?.replace(/^\./, "") ?? "cpp", text: trimCode(body) });
        }
        case "verbatim":
          return block({ type: "verbatim", text: trimCode(takeUntil(/[@\\]endverbatim(?!\w)/g) ?? unfinished(name)) });
        case "snippet": {
          const file = take(PATTERNS.argument);
          if (file === null) return malformed("the name of a file");
          const tag = (take(PATTERNS.line) as string).trim();
          return block({ type: "snippet", file, tag: tag === "" ? null : tag, lang: languageOf(file), text: null });
        }
        case "endcode":
        case "endverbatim":
          return malformed(`a ${match[0].replace("end", "")} before it`);
        case "f]":
        case "f}":
          return malformed(`a \\f${name === "f]" ? "[" : "{"} before it`);
      }
      const note = NOTES.find((kind) => kind === name);
      if (note) return section({ type: "note", kind: note });
      const known = SYNONYMS.get(name) ?? COMMANDS.find((candidate) => isTypo(name, candidate));
      return reject("unknown-command", `Unknown command ${match[0]}`, known === undefined ? null : `Write @${known}`);
    };

    /** Null when it turns out to be plain text. */
    const readContent = (): TokenContent | null => {
      if (command !== undefined) return readCommand(command);
      if (fence !== undefined) {
        const isClosed = takeUntil(new RegExp(`\\n[ \\t>]*${fence}+[ \\t]*(?=\\n|$)`, "g")) !== null;
        if (!isClosed) pos = text.length;
        return { type: "protected" };
      }
      if (ticks !== undefined) {
        const body = takeUntil(new RegExp(`(?<!\`)${ticks}(?!\`)`, "g"));
        if (body !== null && !/\n[ \t]*\n/.test(body)) return { type: "protected" };
        pos = START.lastIndex;
        return null;
      }
      if (html !== undefined) return takeUntil(/-->/g) === null ? null : { type: "protected" };
      if (at !== undefined) return inline({ type: "text", text: "@" });
      if (odd !== undefined) return inline({ type: "text", text: odd });
      if (formula === "$") {
        const tex = takeUntil(/[@\\]f\$/g);
        if (tex === null || /\n[ \t]*\n/.test(tex)) return malformed("another \\f$ in the same paragraph");
        return inline({ type: "math", tex: tex.trim() });
      }
      if (formula === "[") {
        const tex = takeUntil(/[@\\]f\]/g);
        return tex === null ? malformed("a \\f] at the end of the formula") : block({ type: "math", tex: tex.trim() });
      }
      if (formula === "{") {
        pos--;
        const environment = take(PATTERNS.braces);
        if (text[pos] === "{") pos++;
        const tex = takeUntil(/[@\\]f\}/g);
        if (!environment || tex === null) return malformed("an environment and an end, as in \\f{align}{ ... \\f}");
        return block({ type: "math", tex: `\\begin{${environment}}\n${tex.trim()}\n\\end{${environment}}` });
      }
      return null;
    };

    const content = readContent();
    if (content) tokens.push({ ...content, start, end: pos });
  }

  /** The next word without the punctuation after it. */
  function takeWord(): string | null {
    const word = take(PATTERNS.word);
    if (word === null) return null;
    const kept = word.replace(/(?<=[^.,;:!?])[.,;:!?]+$/, "");
    pos -= word.length - kept.length;
    return kept;
  }
}

const DIRECTIONS = new Map<string, DocParam["direction"]>([
  ["in", "in"], ["out", "out"], ["in,out", "in,out"], ["out,in", "in,out"], ["inout", "in,out"],
]);

/** Removes blank lines around code and the indentation that its lines share. */
export function trimCode(text: string): string {
  const lines = text.replace(/^(?:[ \t]*\n)+/, "").trimEnd().split("\n");
  const indentations = lines.filter((line) => line.trim() !== "").map((line) => line.search(/[^ \t]/));
  const shared = Math.min(...indentations);
  return lines.map((line) => line.slice(shared)).join("\n");
}

/** The language of a file by its name, for highlighting. */
function languageOf(file: string): string {
  const extension = /\.(\w+)$/.exec(file)?.[1] ?? "";
  return /^(?:h|hh|hpp|hxx|c|cc|cpp|cxx|ipp|tpp|inl)$/i.test(extension) ? "cpp" : extension;
}

/** Whether one letter was left out, added or changed, or two were swapped. */
function isTypo(written: string, command: string): boolean {
  if (command.length < 4) return false;
  let same = 0;
  while (same < command.length && written[same] === command[same]) same++;
  const a = written.slice(same);
  const b = command.slice(same);
  const swapped = `${b.charAt(1)}${b.charAt(0)}${b.slice(2)}`;
  return a.slice(1) === b || a === b.slice(1) || a.slice(1) === b.slice(1) || a === swapped;
}
