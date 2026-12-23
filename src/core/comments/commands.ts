/**
 * Finds the commands in the text of a comment: SPEC.md section 7.6, and nothing else. Markdown is left alone here,
 * except that commands inside code are not commands.
 */
import type { Block, DocParam, Inline, NoteKind, RuleName, SymbolRef } from "../model.ts";
import { adviseUnsupported, UNSUPPORTED } from "./doxygen.ts";
import { countWhere, startsOfLines } from "./scan.ts";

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
  | { type: "note"; kind: NoteKind }
  /** `@section` and the like. The rest of the line is the title. */
  | { type: "heading"; level: number; id: string };

export type CopyKind = "copydoc" | "copybrief" | "copydetails";

/** A command about the comment as a whole. */
export type Structure =
  | { type: "group"; command: "defgroup" | "addtogroup"; id: string; title: string }
  | { type: "name"; title: string }
  /** `@page`. The one with the id `index` is `@mainpage`, as in Doxygen. */
  | { type: "page"; id: string; title: string }
  | { type: "file" | "namespace"; name: string }
  | { type: "ingroup"; ids: string[] }
  | { type: "copy"; kind: CopyKind; ref: SymbolRef }
  | { type: "internal" | "open" | "close" };

/** Something that takes a place in the text, and that Markdown must not look into. */
export type Item = { display: "inline"; value: Inline } | { display: "block"; value: Block };

type TokenContent =
  /** `subpage` is the id of a page that belongs below this one. */
  | { type: "item"; item: Item; subpage?: string }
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
/** Commands for headings with an id, and their levels. */
const HEADINGS = new Map([
  ["section", 1], ["subsection", 2], ["subsubsection", 3], ["paragraph", 4], ["subparagraph", 5], ["subsubparagraph", 6],
]);
/** The id of the page of `@mainpage`. */
export const MAIN_PAGE = "index";
/** Commands that end the text of the command before them. */
const DIVIDERS = [
  ...NOTES, "brief", "details", "param", "tparam", "return", "retval", "throws", "defgroup", "addtogroup", "ingroup",
  "name", "file", "namespace", "internal", "copydoc", "copybrief", "copydetails", "page", "mainpage", ...HEADINGS.keys(),
];
const COMMANDS = [...DIVIDERS, "anchor", "ref", "subpage", "tableofcontents", "c", "p", "code", "endcode", "snippet", "verbatim", "endverbatim"];

const DIVIDER = `[@\\\\](?:${DIVIDERS.join("|")})(?=[\\s[]|$)`;
/** A command that a space follows, as it does in a sentence but seldom in a path. */
const SPACED = `[@\\\\](?:${COMMANDS.join("|")})(?=[ \\t])`;
/**
 * Where a formula or code in a sentence can't go on, so that one without an end does not hide the next command. For
 * those that may contain blank lines, only a command counts.
 */
const NEXT_COMMAND = `(?<stop>\\n[ \\t]*${DIVIDER})`;
const NEXT_PARAGRAPH = `(?<stop>\\n[ \\t]*(?:\\n|${DIVIDER}))`;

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
    // Not in the middle of words, addresses and paths. After `:` and the like only when it can't be `C:\file`.
    `(?:(?<![\\p{L}\\p{N}]_{0,9}|[./:])|(?<=[.:])(?<!(?<![\\p{L}\\p{N}])\\p{L}:|(?<![^\\s(])\\.{1,2})(?=${SPACED})|(?<=/)(?=[@\\\\](?:c|p|ref)[ \\t])|(?<![\\p{L}\\p{N}]:)(?=\\\\n(?:\\s|$)))` +
      "[@\\\\](?<command>[{}]|f[\\]}]|[a-zA-Z]\\w*)",
  ].join("|"),
  "gmu",
);

/**
 * A formula between dollars: the text before a command in it, and the text from there on. As in Markdown dialects that
 * have such formulas, no space stands inside the dollars and no digit after them, so prices don't count.
 */
const DOLLAR_START = /(?<![\\$\p{L}\p{N}])(\${1,2})(?![\s$])(?:[^$\n]|\n(?![ \t]*\n))*$/u;
const DOLLAR_PAIR = /(?<!\\)(\${1,2})(?![\s$])(?:[^$\n]|\n(?![ \t]*\n))*(?<!\s)\1(?!\d)/g;
/** Code ends the search, because its dollars mean something else. */
const DOLLAR_END = new RegExp(`(?:(?![@\\\\](?:code|verbatim)(?!\\w))[^$\\n\`]|\\n(?![ \\t]*(?:\\n|~~~|${DIVIDER})))*(?<!\\s|[@\\\\]f)([$]{1,2})(?!\\d)`, "y");

/** The name of a group or an anchor. */
const LABEL = "[\\p{L}\\p{N}_-]+";
/** Pieces of a word that may contain spaces: `(int, A<B> (*)(int))`, `<A, B<C, D>>` and `[a, b]`. */
const PIECES = [
  "\\((?:[^()\\n]|\\((?:[^()\\n]|\\((?:[^()\\n]|\\([^()\\n]*\\))*\\))*\\))*\\)",
  "<(?:[^<>\\s]|,[ \\t]+|<(?:[^<>\\s]|,[ \\t]+)*>)*>",
  "\\[(?:[^[\\]\\n]|\\[[^[\\]\\n]*\\])*\\]",
  '"[^"\\s]*"',
].join("|");
const PATTERNS = {
  /** The next word, perhaps on the next line. It ends at brackets and quotes that were opened before it. */
  word: new RegExp(
    `[ \\t]*(?:\\n[ \\t]*(?!${DIVIDER}))?("[^"\\n]*"|(?:${PIECES}|[^\\s()])` +
      `(?:(?!(?<![\\p{L}\\p{N}_])${SPACED}|[@\\\\]f[$[{])(?:${PIECES}|[^\\s()[\\]"]))*)`,
    "uy",
  ),
  /** Belongs to the name of a member function. */
  constant: /((?:[ \t]+const(?!\w))?(?:(?<=const)[ \t]*&&?(?!\w)|[ \t]*&&?(?=[ \t]*(?:[.,;:!?)|]|\n|$)))?)/y,
  /** The type in the name of a conversion, such as `operator const a::B<int>*`. */
  conversion: /([ \t]+(?:(?:const|volatile|unsigned|signed|long|short)[ \t]+)*(?!(?:const|volatile)\b)(?:::)?[\p{L}_][\p{L}\p{N}_]*(?:<(?:[^<>\n]|<[^<>\n]*>)*>)?(?:::[\p{L}_][\p{L}\p{N}_]*(?:<(?:[^<>\n]|<[^<>\n]*>)*>)?)*(?:[ \t]*const(?!\w))?(?:[ \t]*[*&]+)?(?:\(\))?)/uy,
  qualifiers: /((?:[ \t]*(?:const(?!\w)|&&?))+)/y,
  label: new RegExp(`[ \\t]+(${LABEL})(?=\\s|$)`, "uy"),
  labels: new RegExp(`[ \\t]+(${LABEL}(?:[ \\t]+${LABEL})*)(?=[ \\t]*(?:\\n|$|[@\\\\]))`, "uy"),
  anchor: new RegExp(`[ \\t]+(${LABEL})(?=[.,;:!?)\\]"]*(?:\\s|$))`, "uy"),
  argument: /[ \t]+(\S+)/y,
  /** Names between commas. After `[in]` there may be no space. */
  arguments: /(?:[ \t]+|(?<=\]))([^\s,]+(?:[ \t]*,[ \t]*[^\s,]+)*)/y,
  /** A value or a type. As in Doxygen, a colon after it does not belong to it. */
  value: /[ \t]+("[^"\n]*"|\S+?):?(?=\s|$)/y,
  direction: /[ \t]*\[([^\]\n]{0,40})\]/y,
  braces: /\{([^}\n]*)\}/y,
  quoted: /[ \t]*(?:\n[ \t]*)?"((?:[^"\n]|\n(?![ \t]*\n))*)"/y,
  line: /([^\n]*)/y,
  /** The rest of the line, up to `@{` or a command that starts something else. */
  title: new RegExp(`([^\\n]*?)(?=[ \\t]*(?:\\n|$|(?<![\\p{L}\\p{N}_@\\\\])(?:[@\\\\][{}]|${DIVIDER})))`, "uy"),
};

/** Whether a text can be the name of a symbol, such as `a::B`, `f(int)` or `~B`. */
export function isSymbolName(text: string): boolean {
  return /^(?:::)?(?:[\p{L}_][\p{L}\p{N}_]*(?:<[^<>()]*>)?::)*(?:operator *(?:\(\)|[^\s\w()]+)|~?[\p{L}_][\p{L}\p{N}_]*(?:<[^<>()]*>)?)(?:\([^()]*\))?$/u.test(text);
}

export const pending = (query: string): SymbolRef => ({ query, target: null, status: "pending" });

/** Finds the commands, in order. `code` is where Markdown sees code, also in order. */
export function findCommands(text: string, code: readonly Span[] = []): { tokens: Token[]; mistakes: Mistake[] } {
  const tokens: Token[] = [];
  const mistakes: Mistake[] = [];
  const lineStarts = startsOfLines(text);
  let pos = 0;

  const take = (pattern: RegExp): string | null => {
    pattern.lastIndex = pos;
    const match = pattern.exec(text);
    if (match) pos = pattern.lastIndex;
    return match?.[1] ?? null;
  };
  /** Patterns that don't occur in the rest of the text, so that it is not searched again and again. */
  const absent = new Set<string>();
  /** Goes past the next match and returns what is before it; null if there is none before the group `stop`. */
  const takeUntil = (source: string): string | null => {
    if (absent.has(source)) return null;
    const pattern = new RegExp(source, "g");
    pattern.lastIndex = pos;
    const match = pattern.exec(text);
    if (!match) absent.add(source);
    if (!match || match.groups?.["stop"] !== undefined) return null;
    const before = text.slice(pos, match.index);
    pos = pattern.lastIndex;
    return before;
  };

  for (;;) {
    const last = pos;
    START.lastIndex = pos;
    const match = START.exec(text);
    if (!match) return { tokens, mistakes };
    const start = match.index;
    pos = START.lastIndex;
    const { fence, ticks, html, at, odd, formula, command } = match.groups as Record<string, string | undefined>;
    /** Without the list marks before a fence. */
    const mark = fence === undefined ? start : pos - fence.length;
    const openFence = () =>
      mistakes.push({ rule: "malformed-command", message: `${fence} needs a ${fence} at its end`, suggestion: `Put ${fence} on a line of its own after the code`, at: mark });

    const inside = code[countWhere(code, (span) => span.start <= mark) - 1];
    if (inside && mark < inside.end) {
      const isFence = fence !== undefined && mark === inside.start;
      if (isFence && !new RegExp(`\\n[ \\t>]*${fence}+[ \\t]*$`).test(text.slice(mark, inside.end))) openFence();
      pos = inside.end;
      tokens.push({ type: "protected", start: Math.max(inside.start, last), end: pos });
      continue;
    }
    // TeX has `\{` and many names of its own. Without this, each would be reported as something else than what is wrong.
    if (command !== undefined && match[0].startsWith("\\") && (/^[{}]$/.test(command) || !COMMANDS.includes(command))) {
      const dollars = findDollars(tokens.at(-1)?.end ?? 0, start);
      if (dollars) {
        const message = "$ ... $ is not a formula in documentation comments, as in Doxygen";
        const isBlock = text.startsWith("$$", dollars.start);
        const suggestion = isBlock ? "Write \\f[ ... \\f]" : "Write \\f$ ... \\f$";
        mistakes.push({ rule: "malformed-command", message, suggestion, at: dollars.start });
        const written = text.slice(dollars.start, dollars.end).replace(/[ \t]*\n[ \t]*/g, " ");
        tokens.push({ type: "item", item: { display: "inline", value: { type: "unknown-command", text: written } }, ...dollars });
        pos = dollars.end;
        continue;
      }
    }
    const inline = (value: Inline): TokenContent => ({ type: "item", item: { display: "inline", value } });
    const block = (value: Block): TokenContent => ({ type: "item", item: { display: "block", value } });
    const section = (section: Section): TokenContent => ({ type: "section", section });
    const structure = (structure: Structure): TokenContent => ({ type: "structure", structure });
    /** Keeps the command as written and reports it. */
    const reject = (rule: RuleName, message: string, suggestion: string): TokenContent => {
      pos = start + match[0].length;
      mistakes.push({ rule, message, suggestion, at: start });
      return inline({ type: "unknown-command", text: match[0] });
    };
    const malformed = (expected: string, suggestion = "Complete the command, or put it in backticks if it is only text") =>
      reject("malformed-command", `${match[0]} needs ${expected}`, suggestion);

    /**
     * What stands between `@code` and `@endcode`. As in Doxygen, code without an end goes on to the end of the
     * comment. That is reported, and so is another `@code` in the code, because the end is probably that one's.
     */
    const readUntilEnd = (name: string): string => {
      const from = pos;
      const body = takeUntil(`[@\\\\]end${name}(?!\\w)`);
      if (body === null) pos = text.length;
      if (body === null || new RegExp(`^[ \\t]*[@\\\\]${name}(?!\\w)`, "m").test(body)) {
        mistakes.push({ rule: "malformed-command", message: `@${name} needs an @end${name}`, suggestion: `Put @end${name} on a line of its own after the code`, at: start });
      }
      return trimCode(body ?? text.slice(from));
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
          // As in Doxygen, a colon after the name does not belong to it.
          return section({ type: name, names: names.replace(/(?<=[^:]):$/, "").split(",").map((one) => one.trim()), direction });
        }
        case "retval":
        case "throws": {
          const argument = take(PATTERNS.value);
          if (argument === null) return malformed(name === "retval" ? "a value" : "the type of an exception");
          if (name === "throws" && argument.endsWith(",")) return malformed("a single type of exception", "Write one @throws for each type");
          return section({ type: name, name: argument });
        }
        case "defgroup":
        case "addtogroup": {
          const id = take(PATTERNS.label);
          if (id === null) return malformed("the name of a group");
          return structure({ type: "group", command: name, id, title: takeTitle() });
        }
        case "ingroup": {
          const ids = take(PATTERNS.labels);
          if (ids === null) return malformed("the name of a group", "Put only spaces between the names of groups");
          return structure({ type: name, ids: ids.split(/[ \t]+/) });
        }
        case "page": {
          const id = take(PATTERNS.label);
          if (id === null) return malformed("the name of a page");
          return structure({ type: name, id, title: takeTitle() });
        }
        case "mainpage":
          return structure({ type: "page", id: MAIN_PAGE, title: takeTitle() });
        case "name":
          return structure({ type: name, title: takeTitle() });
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
          const target = takeName(PATTERNS.qualifiers);
          if (target === null) return malformed("the name of a symbol");
          return structure({ type: "copy", kind: name, ref: pending(target) });
        }
        case "anchor": {
          const id = take(PATTERNS.anchor);
          if (id === null) return malformed("a name");
          return inline({ type: "anchor", id });
        }
        case "tableofcontents":
          // Every page has one.
          take(PATTERNS.braces);
          return inline({ type: "text", text: "" });
        case "ref":
        case "subpage": {
          const target = name === "ref" ? takeName(PATTERNS.constant) : take(PATTERNS.anchor);
          if (target === null) return malformed(name === "ref" ? "the name of a symbol" : "the name of a page");
          const label = take(PATTERNS.quoted)?.replace(/[ \t]*\n[ \t]*/g, " ") ?? target;
          const value: Inline = { type: "symbol", ref: pending(target), children: [{ type: "text", text: label }] };
          return { type: "item", item: { display: "inline", value }, ...(name === "subpage" ? { subpage: target } : {}) };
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
          return block({ type: "code", lang: lang?.replace(/^\./, "") ?? "cpp", text: readUntilEnd(name) });
        }
        case "verbatim":
          return block({ type: "verbatim", text: readUntilEnd(name) });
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
      const level = HEADINGS.get(name);
      if (level !== undefined) {
        const id = take(PATTERNS.label);
        return id === null ? malformed("a name before its title") : section({ type: "heading", level, id });
      }
      const note = NOTES.find((kind) => kind === name);
      if (note) return section({ type: "note", kind: note });
      if (!SYNONYMS.has(name) && UNSUPPORTED.has(name)) return reject("unknown-command", `varde does not support ${match[0]}`, adviseUnsupported(name));
      const known = SYNONYMS.get(name) ?? COMMANDS.find((candidate) => isTypo(name, candidate));
      return reject("unknown-command", `Unknown command ${match[0]}`, known === undefined ? "Correct the name, or put it in backticks if it is only text" : `Write @${known}`);
    };

    /** Null when it turns out to be plain text. */
    const readContent = (): TokenContent | null => {
      if (command !== undefined) return readCommand(command);
      if (fence !== undefined) {
        const isClosed = takeUntil(`\\n[ \\t>]*${fence}+[ \\t]*(?=\\n|$)`) !== null;
        if (!isClosed) {
          openFence();
          pos = text.length;
        }
        return { type: "protected" };
      }
      if (ticks !== undefined) {
        if (takeUntil(`${NEXT_PARAGRAPH}|(?<!\`)${ticks}(?!\`)`) !== null) return { type: "protected" };
        pos = START.lastIndex;
        return null;
      }
      if (html !== undefined) return takeUntil("-->") === null ? null : { type: "protected" };
      if (at !== undefined) return inline({ type: "text", text: "@" });
      if (odd !== undefined) return inline({ type: "text", text: odd });
      if (formula === "$") {
        const tex = takeUntil(`${NEXT_PARAGRAPH}|[@\\\\]f\\$`);
        if (tex === null) return malformed("another \\f$ in the same paragraph");
        return inline({ type: "math", tex: tex.trim() });
      }
      if (formula === "[") {
        const tex = takeUntil(`${NEXT_COMMAND}|[@\\\\]f\\]`);
        return tex === null ? malformed("a \\f] at the end of the formula") : block({ type: "math", tex: tex.trim() });
      }
      if (formula === "{") {
        pos--;
        const environment = take(PATTERNS.braces);
        if (text[pos] === "{") pos++;
        const tex = takeUntil(`${NEXT_COMMAND}|[@\\\\]f\\}`);
        if (!environment || tex === null) return malformed("an environment and an end, as in \\f{align}{ ... \\f}");
        return block({ type: "math", tex: `\\begin{${environment}}\n${tex.trim()}\n\\end{${environment}}` });
      }
      return null;
    };

    const content = readContent();
    if (content) tokens.push({ ...content, start, end: pos });
  }

  /** The formula between dollars around a command, if the text since `from` has the start of one. */
  function findDollars(from: number, command: number): Span | null {
    const before = text.slice(from, command).replace(DOLLAR_PAIR, (pair) => " ".repeat(pair.length));
    const opening = DOLLAR_START.exec(before);
    if (!opening) return null;
    DOLLAR_END.lastIndex = command;
    const closing = DOLLAR_END.exec(text);
    return closing?.[1] === opening[1] ? { start: from + opening.index, end: DOLLAR_END.lastIndex } : null;
  }

  /** The next word without the punctuation and the Markdown marks after it. */
  function takeWord(): string | null {
    const start = pos;
    const taken = take(PATTERNS.word);
    if (taken === null) return null;
    // In a row of a table, the next `|` ends the cell.
    const lineStart = lineStarts[countWhere(lineStarts, (at) => at <= start) - 1] as number;
    const word = /^[ \t]*\|/.test(text.slice(lineStart, start)) ? taken.replace(/(?<!^|\\)\|.*$/, "") : taken;
    pos -= taken.length - word.length;
    const marks = /([*_~]+)[.,;:!?]*$/.exec(word)?.[1];
    // Of `*a, @c b*`, the last star belongs to the word, as in Doxygen.
    const command = /(.?)[@\\]\w+$/.exec(text.slice(Math.max(0, start - 20), start))?.[1];
    const isClosing = marks !== undefined && (marks.length > 1 || command === marks) && isMarkOpen(marks, start);
    const kept = word
      .replace(isClosing ? /(?<=[^*_~])[*_~]+[.,;:!?]*$/ : /$/, "")
      .replace(/(?<=[^.,;:!?])[.,;:!?]+$/, "")
      // As in `@c true/@c false`.
      .replace(COMMAND.test(text.slice(pos, pos + 20)) ? /(?<=[\p{L}\p{N}_)\]>])[/&|+=-]+$/u : /$/, "");
    pos -= word.length - kept.length;
    return kept;
  }

  /** The next word as the name of a symbol, with what may stand after its parameters. */
  function takeName(rest: RegExp): string | null {
    const first = takeWord();
    const word = first !== null && /(?:^|::)operator$/.test(first) ? first + (take(PATTERNS.conversion) ?? "") : first;
    return word?.endsWith(")") ? word + (take(rest) ?? "") : word;
  }

  /** Whether marks such as `**` before the current command are open, so that the same marks after its word close them. */
  function isMarkOpen(marks: string, at: number): boolean {
    const before = text.slice(Math.max(0, at - 1000), at).replace(/^[^]*\n[ \t]*\n/, "").replace(/[@\\]\w+$/, "");
    const mark = marks.replaceAll("*", "\\*");
    const count = (pattern: string) => before.match(new RegExp(pattern, "gu"))?.length ?? 0;
    return count(`(?<![\\p{L}\\p{N}*_~])${mark}(?![\\s*_~])`) > count(`(?<![\\s*_~])${mark}(?![\\p{L}\\p{N}*_~])`);
  }

  function takeTitle(): string {
    return (take(PATTERNS.title) as string).trim();
  }
}

const COMMAND = new RegExp(`^${SPACED}`);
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
export function languageOf(file: string): string {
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
