/**
 * Finds the commands in the text of a comment: SPEC.md section 7.6, and nothing else. Markdown is left alone here,
 * except that commands inside code are not commands.
 */
import type { Block, DocParam, Inline, NoteKind, RuleName, SymbolRef } from "../model.ts";
import { type Aliases, argumentsOf, findBraces, splitArguments } from "./aliases.ts";
import { adviseUnsupported, LEFT_OUT, UNSUPPORTED } from "./doxygen.ts";
import { adaptFormula } from "./formulas.ts";
import { CODE_TAGS, decodeEntities, HIDDEN_TAGS, lengthOf, pairTags, readTag, TAG, type Tag } from "./html.ts";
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
  /** For `par`, the rest of the line is its title, unless there is one here. */
  | { type: "note"; kind: NoteKind; title?: string }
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
  /** The name of the class that a function belongs to. */
  | { type: "relates"; name: string }
  | { type: "internal" | "open" | "close" };

/** Something that takes a place in the text, and that Markdown must not look into. */
export type Item = { display: "inline"; value: Inline } | { display: "block"; value: Block } | { display: "tag"; value: Tag };

type TokenContent =
  /** `subpage` is the id of a page that belongs below this one. `isEscape` is for a sign or a word that is only text. */
  | { type: "item"; item: Item; subpage?: string; isEscape?: true }
  | { type: "section"; section: Section }
  | { type: "structure"; structure: Structure }
  /** Code or an HTML comment, for Markdown to read. */
  | { type: "protected" }
  /** `@li`: the start of an item of a list. */
  | { type: "bullet" }
  /** Only when the names of aliases are asked for. */
  | { type: "alias"; name: string; argument: string | null };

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
  ["short", "brief"], ["e", "em"], ["a", "em"], ["arg", "li"], ["authors", "author"], ["related", "relates"], ["relatedalso", "relates"], ["relatesalso", "relates"],
]);
/** What is shown as a note with this title. */
const TITLES = new Map([["author", "Author"], ["authors", "Authors"], ["date", "Date"], ["version", "Version"]]);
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
  "returns", "result", "throw", "exception", "sa", "remarks", "short", "author", "authors", "date", "version", "relates", "related", "relatesalso", "relatedalso",
];
const COMMANDS = [
  ...DIVIDERS, "anchor", "ref", "subpage", "tableofcontents", "c", "p", "code", "endcode", "snippet", "verbatim", "endverbatim", "e", "em", "a", "b", "n", "li", "arg", "image", "cite", ...LEFT_OUT.keys(),
];

/** Those that mean something else in formulas. */
const TEX: ReadonlySet<string> = new Set(["a", "b", "e", "em", "n", "dot", "date", "author", "cite", "arg"]);

const DIVIDER = `[@\\\\](?:${DIVIDERS.join("|")})(?=[\\s[]|$)`;
/** A command that a space follows, as it does in a sentence but seldom in a path. */
const SPACED = `[@\\\\](?:${COMMANDS.join("|")})(?=[ \\t])`;
/**
 * Where a formula or code in a sentence can't go on, so that one without an end does not hide the next command. For
 * those that may contain blank lines, only a command counts.
 */
const NEXT_COMMAND = `(?<stop>\\n[ \\t]*${DIVIDER})`;
const NEXT_PARAGRAPH = `(?<stop>\\n[ \\t]*(?:\\n|${DIVIDER}))`;

/** The part of an address up to here. */
const ADDRESS = "(?:://|\\]\\()\\S{0,300}";

/** What may be a command, or keep something else from being one. */
const startWith = (dollars: boolean): RegExp => new RegExp(
  [
    // A fence, possibly in a list or a quote.
    "^[ \\t]*(?:(?:[-*+]|\\d{1,9}[.)]|>)[ \\t]+)*(?<fence>`{3,}(?![^\\n]*`)|~{3,})",
    "(?<ticks>`+)",
    "(?<html><!--)",
    // `@@` stands for `@`, and `@<` for `<`. After a backslash, Markdown takes punctuation as it is.
    `@(?<at>@|(?:[<>"]|(?<![\\p{L}\\p{N}]@)[&$#%])(?<!${ADDRESS}))`,
    // Keeps a word from being a link. `%C3` in an address and `%d` in other places are something else.
    `%(?<=(?:^|[\\s(>*]|::)%)(?<!${ADDRESS})(?<unlinked>[\\p{L}_][\\p{L}\\p{N}_]*(?:::~?[\\p{L}_][\\p{L}\\p{N}_]*)*(?:\\(\\))?)`,
    "\\\\[!-/:-@[-`|~]",
    // Sätteri drops the first and changes the second.
    "(?<odd>[\\uFEFF\\p{Cs}])",
    "[@\\\\]f(?<formula>[$[{])",
    TAG,
    ...(dollars ? ["(?<dollars>\\${1,2})"] : []),
    // Not in the middle of words, addresses and paths. After `:` and the like only when it can't be `C:\file`.
    `(?:(?<![\\p{L}\\p{N}]_{0,9}|[./:])|(?<=[.:])(?<!(?<![\\p{L}\\p{N}])\\p{L}:|(?<![^\\s(])\\.{1,2})(?=${SPACED})|(?<=/)(?=[@\\\\](?:c|p|ref)[ \\t])|(?<![\\p{L}\\p{N}]:)(?=\\\\n(?:\\s|$)))` +
      "[@\\\\](?<command>[{}]|f[\\]}]|[a-zA-Z]\\w*)",
  ].join("|"),
  "gmu",
);
const START = startWith(false);
const START_WITH_DOLLARS = startWith(true);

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
  anchor: new RegExp(`[ \\t]+(${LABEL})(?=[.,;:!?)\\]"]*(?:\\s|$|<(?:/[a-zA-Z]|[bB][rR](?![a-zA-Z]))))`, "uy"),
  argument: /[ \t]+(\S+)/y,
  /** Names between commas. After `[in]` there may be no space. */
  arguments: /(?:[ \t]+|(?<=\]))([^\s,]+(?:[ \t]*,[ \t]*[^\s,]+)*)/y,
  /** A value or a type. As in Doxygen, a colon after it does not belong to it. */
  value: /[ \t]+("[^"\n]*"|\S+?):?(?=\s|$)/y,
  direction: /[ \t]*\[([^\]\n]{0,40})\]/y,
  braces: /\{([^}\n]*)\}/y,
  quoted: /[ \t]*(?:\n[ \t]*)?"((?:[^"\n]|\n(?![ \t]*\n))*)"/y,
  line: /([^\n]*)/y,
  key: /[ \t]+([\p{L}\p{N}_][^\s,;(){}[\]"'<>\\@*|`]*)/uy,
  picture: /(?:\{[^}\n]*\})?[ \t]+((?:html|latex|docbook|rtf|xml)[ \t]+(?:"[^"\n]+"|[^\s"]+))/y,
  caption: /[ \t]*"((?:[^"\\\n]|\\.)*)"/y,
  dimension: /[ \t]+((?:width|height)=\S+)/y,
  /** The rest of the line, up to `@{` or a command that starts something else. */
  title: new RegExp(`([^\\n]*?)(?=[ \\t]*(?:\\n|$|(?<![\\p{L}\\p{N}_@\\\\])(?:[@\\\\][{}]|${DIVIDER})))`, "uy"),
};

/** Whether a text can be the name of a symbol, such as `a::B`, `f(int)` or `~B`. */
export function isSymbolName(text: string): boolean {
  return /^(?:::)?(?:[\p{L}_][\p{L}\p{N}_]*(?:<[^<>()]*>)?::)*(?:operator *(?:\(\)|[^\s\w()]+)|~?[\p{L}_][\p{L}\p{N}_]*(?:<[^<>()]*>)?)(?:\([^()]*\))?$/u.test(text);
}

export interface CommandOptions {
  /** Whether `$x$` is a formula. */
  dollars?: boolean;
  aliases?: Aliases;
  /** Whether to give the places of aliases, instead of reporting them. */
  findAliases?: boolean;
}

export const pending = (query: string): SymbolRef => ({ query, target: null, status: "pending" });

/** Finds the commands, in order. `code` is where Markdown sees code, also in order. */
export function findCommands(text: string, code: readonly Span[] = [], options: CommandOptions = {}): { tokens: Token[]; mistakes: Mistake[] } {
  const { dollars = false, aliases = {}, findAliases = false } = options;
  const START_HERE = dollars ? START_WITH_DOLLARS : START;
  /** Made when an alias needs it. */
  let braces: Map<number, number> | null = null;
  /** Where the braces of an alias end that can't be replaced. Those in them are not what is wrong. */
  let wrongUntil = 0;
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
  const quotes = { from: 0, isOpen: false };
  /** Whether a quotation mark stands before a place in its line that has no other one yet. The places come in order. */
  const isQuoted = (at: number): boolean => {
    for (; quotes.from < at; quotes.from++) {
      if (text[quotes.from] === "\n") quotes.isOpen = false;
      else if (text[quotes.from] === '"') quotes.isOpen = !quotes.isOpen;
    }
    return quotes.isOpen;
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
    START_HERE.lastIndex = pos;
    const match = START_HERE.exec(text);
    if (!match) return { tokens, mistakes };
    const start = match.index;
    pos = START_HERE.lastIndex;
    const { fence, ticks, html, at, unlinked, odd, formula, command, dollars: opening, end: slash, tag, attributes } = match.groups as Record<string, string | undefined>;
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
    if (!dollars && command !== undefined && match[0].startsWith("\\") && (/^[{}]$/.test(command) || TEX.has(command) || !COMMANDS.includes(command))) {
      const dollars = findDollars(tokens.at(-1)?.end ?? 0, start);
      if (dollars) {
        const message = "$ ... $ is not a formula in documentation comments, as in Doxygen";
        const isBlock = text.startsWith("$$", dollars.start);
        const suggestion = `Write ${isBlock ? "\\f[ ... \\f]" : "\\f$ ... \\f$"}, or set \`comments.dollars\` to true in the configuration`;
        mistakes.push({ rule: "malformed-command", message, suggestion, at: dollars.start });
        const written = text.slice(dollars.start, dollars.end).replace(/[ \t]*\n[ \t]*/g, " ");
        tokens.push({ type: "item", item: { display: "inline", value: { type: "unknown-command", text: written } }, ...dollars });
        pos = dollars.end;
        continue;
      }
    }
    const inline = (value: Inline): TokenContent => ({ type: "item", item: { display: "inline", value } });
    const escape = (value: Inline): TokenContent => ({ type: "item", item: { display: "inline", value }, isEscape: true });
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
    const readCommand = (written: string): TokenContent => {
      const name = SYNONYMS.get(written) ?? written;
      const title = TITLES.get(written);
      if (title !== undefined) return section({ type: "note", kind: "par", title });
      if (LEFT_OUT.has(name)) return leaveOut(name);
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
        case "relates": {
          const target = takeName(PATTERNS.qualifiers);
          if (target === null) return malformed("the name of a class");
          return structure({ type: name, name: target });
        }
        case "em":
        case "b": {
          const word = takeWord();
          if (word === null) return malformed("a word");
          return inline({ type: name === "b" ? "strong" : "emphasis", children: [unlink(word)] });
        }
        case "n":
          return inline({ type: "break" });
        case "li":
          return { type: "bullet" };
        case "cite": {
          const taken = take(PATTERNS.key);
          if (taken === null) return malformed("the key of an entry in the bibliography");
          const marks = /(_+)[.:!?]*$/.exec(taken)?.[1];
          const key = taken.replace(marks !== undefined && isMarkOpen(marks, start) ? /_+[.:!?]*$/ : /[.:!?]+$/, "");
          pos -= taken.length - key.length;
          return inline({ type: "citation", key, number: null });
        }
        case "image": {
          const [, format, file = ""] = /^(\w+)[ \t]+"?([^"]*)"?$/.exec(take(PATTERNS.picture) ?? "") ?? [];
          if (format === undefined) return malformed("a format and a file, as in @image html a.png");
          const caption = withoutPercent(take(PATTERNS.caption)?.replace(/\\(["\\])/g, "$1").trim() ?? "");
          let width: string | null = null;
          for (let size = take(PATTERNS.dimension); size !== null; size = take(PATTERNS.dimension)) if (size.startsWith("width=")) width = lengthOf(size.slice(6));
          if (format !== "html") return leftOut(`The picture ${file} for ${format} is not shown`, "Add @image html, or remove it");
          const isFile = !/^(?:[a-z][a-z\d+.-]+:)?\/\//i.test(file);
          const picture: Inline = { type: "image", url: file, alt: "", title: null, ...(isFile ? { isFile } : {}), ...(width === null ? {} : { width }) };
          return block({ type: "figure", children: [picture], caption: caption || null });
        }
        case "c":
        case "p": {
          const word = takeWord();
          if (word === null) return malformed("a word");
          // `@p` names a parameter, and those are never links. With a `%`, no word is one.
          return inline({ type: "code", text: unlink(word).text, ref: name === "c" && isSymbolName(word) ? pending(word) : null });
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
      if (UNSUPPORTED.has(name)) return reject("unknown-command", `varde does not support ${match[0]}`, adviseUnsupported(name));
      const known = COMMANDS.find((candidate) => isTypo(name, candidate));
      return reject("unknown-command", `Unknown command ${match[0]}`, known === undefined ? "Correct the name, or put it in backticks if it is only text" : `Write @${known}`);
    };

    /** For what readers don't get to see. */
    const leftOut = (message: string, suggestion: string): TokenContent => {
      mistakes.push({ rule: "left-out", message, suggestion, at: start });
      return inline({ type: "text", text: "" });
    };
    const leaveOut = (name: string): TokenContent => {
      const { end, suggestion } = LEFT_OUT.get(name) as { end: string | null; suggestion: string };
      if (end === null) take(PATTERNS.line);
      else if (takeUntil(`[@\\\\]${end}(?!\\w)`) === null) return malformed(`an @${end}`);
      return leftOut(end === null ? `@${name} is not shown` : `What is between @${name} and @${end} is not shown`, suggestion);
    };

    const readAlias = (name: string): TokenContent => {
      const count = argumentsOf(aliases[name] as string);
      const end = count > 0 ? (braces ??= findBraces(text)).get(pos) : undefined;
      const argument = end === undefined ? null : text.slice(pos + 1, end);
      if (argument !== null) pos += argument.length + 2;
      if (findAliases) return { type: "alias", name, argument };
      if (start < wrongUntil) {
        pos = start + match[0].length;
        return inline({ type: "unknown-command", text: match[0] });
      }
      if (end !== undefined) wrongUntil = end;
      const parts = argument === null ? 0 : splitArguments(argument, count, findCommands(argument, [], { dollars, aliases, findAliases: true }).tokens).length;
      if (parts !== count) return malformed(`${count} ${count === 1 ? "text" : "texts, with commas between them,"} in braces`);
      return malformed("a text in which it is not itself", "Correct `comments.aliases` in the configuration, or use fewer in each other");
    };

    /**
     * What is between two tags for code, as the pieces that it consists of. Commands about the comment are only text
     * there, and so are formulas in `<pre>`.
     */
    const readCode = (from: number, inner: string, isPre: boolean): { value: Inline; end: number }[] => {
      const pieces: { value: Inline; end: number }[] = [];
      let code = "";
      let isPlain = false;
      const finish = (end: number): void => {
        const text = isPre ? code : code.replace(/\s*\n\s*/g, " ");
        if (text !== "") pieces.push({ value: { type: "code", text, ref: isSymbolName(text) && !isPlain ? pending(text) : null }, end });
        code = "";
        isPlain = false;
      };
      const plain = (written: string): string => decodeEntities(written.replace(/\\([!-/:-@[-`|~])/g, "$1"));
      let last = 0;
      const { tokens } = findCommands(inner, [], { dollars, aliases });
      // What belongs to no other tag is a template, such as `vector<b>`.
      pairTags(inner, tokens, []);
      for (const token of tokens) {
        const written = inner.slice(token.start, token.end);
        code += plain(inner.slice(last, token.start));
        last = token.end;
        const item = token.type === "item" ? token.item : null;
        if (item?.display === "tag") {
          if (item.value.meaning === "break") code += "\n";
          else if (item.value.pair === null) code += written;
          continue;
        }
        const value = item?.display === "inline" ? item.value : null;
        if (value?.type === "text" && value.isPlain) {
          code += isPre ? written : value.text;
          isPlain = true;
          continue;
        }
        if (!isPre && (value?.type === "math" || value?.type === "symbol")) {
          finish(from + token.start);
          const text = textOf(value);
          pieces.push({ value: value.type === "math" ? value : { ...value, children: [{ type: "code", text, ref: null }] }, end: from + token.end });
        } else if (value && ["code", "emphasis", "strong", "symbol", "text"].includes(value.type)) code += textOf(value);
        else code += token.type === "protected" ? plain(written) : written;
      }
      code += plain(inner.slice(last));
      finish(from + inner.length);
      return pieces;
    };

    const readHtml = (name: string, isEnd: boolean): TokenContent | null => {
      const lower = name.toLowerCase();
      const after = pos;
      /** Goes past the end of an element that Markdown must not look into. */
      const readElement = (stop: string): string | null => {
        const letters = lower.replace(/[a-z]/g, (letter) => `[${letter}${letter.toUpperCase()}]`);
        return isEnd ? null : takeUntil(`${stop}</${letters}[ \\t]*>`);
      };
      const lonely = (): TokenContent => {
        pos = after;
        mistakes.push({
          rule: "malformed-command", message: isEnd ? `${match[0]} has no <${lower}> before it` : `${match[0]} needs a </${lower}>`,
          suggestion: "Add it, or put the text in backticks if it is no HTML", at: start,
        });
        return inline({ type: "text", text: match[0] });
      };
      if (HIDDEN_TAGS.has(lower)) return readElement("") === null ? lonely() : leftOut(`What is between <${lower}> and </${lower}> is not shown`, "Remove it");
      if (lower === "pre") {
        const inner = readElement(`${NEXT_COMMAND}|`);
        return inner === null ? lonely() : block({ type: "verbatim", text: trimCode(readCode(after, inner, true).map(({ value }) => textOf(value)).join("")) });
      }
      if (CODE_TAGS.has(lower)) {
        const inner = readElement(`${NEXT_PARAGRAPH}|`);
        if (inner === null) return lonely();
        let from = start;
        const pieces = readCode(after, inner, false);
        for (const { value, end } of pieces.slice(0, -1)) {
          tokens.push({ ...inline(value), start: from, end });
          from = end;
        }
        tokens.push({ ...inline(pieces.at(-1)?.value ?? { type: "text", text: "" }), start: from, end: pos });
        return null;
      }
      const isAttached = lower === "p" && !isEnd && /[\p{L}\p{N}_]$/u.test(text.slice(Math.max(0, start - 2), start));
      const known = isAttached ? null : readTag(name, isEnd, attributes as string);
      if (known?.meaning === "link" && !isEnd && match[0].endsWith("/>") && !known.attributes.has("href")) {
        // As in Doxygen, `<a name="x"/>` needs no end.
        const id = known.attributes.get("id") ?? known.attributes.get("name") ?? "";
        return inline(/^\S+$/.test(id) ? { type: "anchor", id } : { type: "text", text: "" });
      }
      if (known) return { type: "item", item: { display: "tag", value: known } };
      // At the start of a line, Markdown would take all that follows for HTML. Else it sees that this is only text.
      return isAttached || /(?:^|\n)[ \t>*+-]*$/.test(text.slice(Math.max(0, start - 100), start)) ? inline({ type: "text", text: match[0] }) : null;
    };

    /** Null when it turns out to be plain text. */
    const readContent = (): TokenContent | null => {
      if (command !== undefined) return Object.hasOwn(aliases, command) ? readAlias(command) : readCommand(command);
      if (tag !== undefined) return readHtml(tag, slash !== "");
      if (opening !== undefined) {
        const after = pos;
        const tex = takeUntil(`${NEXT_PARAGRAPH}|(?<!\\\\)${opening.replaceAll("$", "\\$")}`);
        // As in `$HOME and $PATH`, where the second starts something as well.
        const isNext = tex !== null && /^\S[^]*\s$/.test(tex) && /^[\p{L}\p{N}_{(\\]/u.test(text.slice(pos, pos + 2));
        if (tex?.trim() && !isNext && !/^\d/.test(text.slice(pos, pos + 1))) {
          const isBlock = opening === "$$";
          const value = { type: "math" as const, tex: adaptFormula(tex.trim(), isBlock) };
          return isBlock ? block(value) : inline(value);
        }
        if (tex !== null && tex.trim() === "") return inline({ type: "text", text: text.slice(start, pos) });
        // What looks like a price needs no advice.
        if ((tex === null || isNext) && !/\d/.test(text.charAt(after))) {
          mistakes.push({ rule: "malformed-command", message: `${opening} needs another ${opening} in the same paragraph`, suggestion: "Write \\$ for a dollar that starts no formula", at: start });
        }
        pos = after;
        return inline({ type: "text", text: opening });
      }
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
        pos = START_HERE.lastIndex;
        return null;
      }
      if (html !== undefined) return takeUntil("-->") === null ? null : { type: "protected" };
      if (at !== undefined) return escape({ type: "text", text: at });
      if (unlinked !== undefined) return isQuoted(start) ? null : escape({ type: "text", text: unlinked, isPlain: true });
      if (odd !== undefined) return inline({ type: "text", text: odd });
      if (formula === "$") {
        const tex = takeUntil(`${NEXT_PARAGRAPH}|[@\\\\]f\\$`);
        if (tex === null) return malformed("another \\f$ in the same paragraph");
        return inline({ type: "math", tex: adaptFormula(tex.trim(), false) });
      }
      if (formula === "[") {
        const tex = takeUntil(`${NEXT_COMMAND}|[@\\\\]f\\]`);
        return tex === null ? malformed("a \\f] at the end of the formula") : block({ type: "math", tex: adaptFormula(tex.trim(), true) });
      }
      if (formula === "{") {
        pos--;
        const environment = take(PATTERNS.braces);
        if (text[pos] === "{") pos++;
        const tex = takeUntil(`${NEXT_COMMAND}|[@\\\\]f\\}`);
        if (!environment || tex === null) return malformed("an environment and an end, as in \\f{align}{ ... \\f}");
        return block({ type: "math", tex: adaptFormula(`\\begin{${environment}}\n${tex.trim()}\n\\end{${environment}}`, true) });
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
    const cell = /^[ \t]*\|/.test(text.slice(lineStart, start)) ? taken.replace(/(?<!^|\\)\|.*$/, "") : taken;
    // So does the end of what is around it in HTML.
    const word = cell.replace(/(?<!^)<(?:\/[a-z]|br\b).*$/i, "");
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
    return kept.replace(/@([@<>&])/g, "$1");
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
    return withoutPercent((take(PATTERNS.title) as string).trim());
  }
}

/** A word as text, and without the `%` in front that keeps it from being a link. */
const unlink = (word: string): Extract<Inline, { type: "text" }> =>
  /^%[\p{L}_]/u.test(word) ? { type: "text", text: word.slice(1), isPlain: true } : { type: "text", text: word };

/** For text in which nothing becomes a link anyway. */
const withoutPercent = (text: string): string => text.replace(/(?<=^|[\s(])%(?=[\p{L}_])/gu, "");

/** The text of a piece of code. */
const textOf = (inline: Inline): string => ("text" in inline ? inline.text : "children" in inline ? inline.children.map(textOf).join("") : "");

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
