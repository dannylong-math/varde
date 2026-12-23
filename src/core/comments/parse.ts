/** Reads a documentation comment: commands, Markdown and units. SPEC.md sections 4.4, 7.3 and 7.6. */
import type { Block, Documentation, Inline, NoteKind, Problem, RuleName, SymbolRef, Unit } from "../model.ts";
import type { ResolvedOptions } from "../options.ts";
import type { SourceRange } from "../raw.ts";
import { type CopyKind, findCommands, isSymbolName, type Mistake, pending, type Section, type Span, type Structure, type Token } from "./commands.ts";
import { findCode, MarkdownReader } from "./markdown.ts";
import { countWhere, type DocComment, type Position, positionAt, startsOfLines } from "./scan.ts";
import { plainText } from "./text.ts";
import { looksLikeUnit, parseUnit } from "./units.ts";

/** What a part of a comment documents. */
export type EntryTarget =
  /** The declaration next to the comment. */
  | { kind: "declaration" }
  | { kind: "group"; command: "defgroup" | "addtogroup"; id: string; title: string }
  /** `@name`. A `@{` normally follows. */
  | { kind: "name"; title: string }
  /** `@page`, or `@mainpage` with the id `MAIN_PAGE`. */
  | { kind: "page"; id: string; title: string }
  /** `name` is null when it means the file that the comment is in. */
  | { kind: "file"; name: string | null }
  | { kind: "namespace"; name: string };

/** A request for the documentation of another symbol. It belongs in front of `docs.body[at]`. */
export type Copy = { kind: CopyKind; ref: SymbolRef; at: number } & Position;

export interface DocsEntry {
  type: "docs";
  target: EntryTarget;
  /** Null when the comment only has commands such as `@ingroup`. */
  docs: Documentation | null;
  /** From `@copydoc` and the like. */
  copies: Copy[];
  /** What follows `@internal`, if there is one. When there is nothing before it, the symbol as a whole is internal. */
  internal: { docs: Documentation | null; copies: Copy[] } | null;
  /**
   * What the brief is if this documents a variable, a field or an enumerator, for which a unit at the end of the
   * brief counts. Null when there is no unit there.
   */
  measured: { brief: Inline[]; unit: Unit } | null;
  /** The warning about the brief's unit, which also applies only to those. */
  unitProblem: Problem | null;
  /** From `@ingroup`. */
  groups: ({ id: string } & Position)[];
  /** From `@subpage`. Missing if there is none. */
  subpages?: ({ id: string } & Position)[];
  /** Whether it follows `@{` in the same comment. Doxygen adds such text to the group: SPEC.md section 4.4. Here it does so only if no declaration follows. */
  joinedToGroup: boolean;
  /** Where this part of the comment is. `docs.range` is the whole comment. */
  range: SourceRange;
}

/** `@{` or `@}`. */
export type MarkerEntry = { type: "open" | "close" } & Position;

export type CommentEntry = DocsEntry | MarkerEntry;

export interface ParsedComment {
  comment: DocComment;
  /** In the order of the comment. Most comments have one; `@}`, `@name X` and `@{` in one comment give three. */
  entries: CommentEntry[];
  problems: Problem[];
}

export type ParseOptions = Pick<ResolvedOptions, "units">;

/** One `Documentation` while it is being read. */
class DocsBuilder {
  brief: Inline[] | null = null;
  /** Where the brief starts in the comment's text. */
  briefStart = 0;
  body: Block[] = [];
  /** Index in `body` of the paragraph that becomes the brief when there is no `@brief`. */
  candidate: number | null = null;
  /** Something came first that can't be the brief, so that the text after it isn't either. */
  sealed = false;
  readonly params: Documentation["params"] = [];
  readonly tparams: Documentation["tparams"] = [];
  returns: Documentation["returns"] = null;
  readonly retvals: Documentation["retvals"] = [];
  readonly throws: Documentation["throws"] = [];
  readonly copies: Copy[] = [];

  finish(range: SourceRange): Documentation | null {
    const { params, tparams, retvals, throws } = this;
    if (this.brief === null && this.candidate !== null) {
      const [paragraph] = this.body.splice(this.candidate, 1) as [Extract<Block, { type: "paragraph" }>];
      this.brief = paragraph.children;
      for (const copy of this.copies) if (copy.at > this.candidate) copy.at--;
    }
    const isEmpty = !this.brief && !this.returns && [this.body, params, tparams, retvals, throws].every((list) => list.length === 0);
    if (isEmpty) return null;
    const { body, returns } = this;
    return { brief: this.brief ?? [], body, params, tparams, returns, retvals, throws, unit: null, range };
  }
}

/** One `DocsEntry` while it is being read. */
interface EntryDraft {
  target: EntryTarget;
  start: number;
  docs: DocsBuilder;
  internal: DocsBuilder | null;
  groups: DocsEntry["groups"];
  subpages: NonNullable<DocsEntry["subpages"]>;
  joinedToGroup: boolean;
}

/** What is known about a comment before its text is read. */
interface Preparation {
  tokens: Token[];
  mistakes: Mistake[];
  /** Where Markdown sees code, in order. */
  code: Span[];
  reader: MarkdownReader;
}

export function parseComment(comment: DocComment, options: ParseOptions): ParsedComment {
  const { text } = comment;
  // Commands decide what is code, as in `@code`, and code decides what is a command. So first look for code that
  // is only indented, with everything that has an end of its own out of the way.
  const code = findCode(mask(text, findCommands(text)));
  const reader = new MarkdownReader(text);
  const preparation = { ...findCommands(text, code), code, reader };
  const first = readComment(comment, options, preparation);
  if (!reader.hasDefinitions) return first;
  reader.restart();
  readComment(comment, options, preparation);
  reader.restart();
  return readComment(comment, options, preparation);
}

function readComment(comment: DocComment, options: ParseOptions, { tokens, mistakes, code, reader }: Preparation): ParsedComment {
  const { text } = comment;
  const { enabled, extraSymbols } = options.units;
  const lineStarts = startsOfLines(text);
  const entries: CommentEntry[] = [];
  const problems: Problem[] = [];

  const problem = (rule: RuleName, message: string, suggestion: string | null, at: number): Problem => {
    const { line, column } = positionAt(comment, at);
    return { rule, severity: "warning", message, suggestion, file: comment.range.file, line, column };
  };

  for (const { rule, message, suggestion, at } of mistakes) problems.push(problem(rule, message, suggestion, at));

  let entry = newEntry(0, false);
  const docs = (): DocsBuilder => entry.internal ?? entry.docs;

  const breaks = tokens.filter((token) => token.type === "section" || token.type === "structure");
  let at = 0;
  breaks.forEach((token, index) => {
    addBody(at, token.start);
    const limit = breaks[index + 1]?.start ?? text.length;
    at = token.type === "section" ? addSection(token.section, token, limit) : addStructure(token.structure, token);
  });
  addBody(at, text.length);
  finishEntry(text.length);
  return { comment, entries, problems };

  // -------------------------------------------------------------- entries

  function newEntry(start: number, joinedToGroup: boolean): EntryDraft {
    return { target: { kind: "declaration" }, start, docs: new DocsBuilder(), internal: null, groups: [], subpages: [], joinedToGroup };
  }

  function finishEntry(end: number): void {
    const { target, internal, groups, subpages } = entry;
    const joinedToGroup = entry.joinedToGroup && target.kind === "declaration";
    const { copies } = entry.docs;
    const documentation = entry.docs.finish(comment.range);
    const start = entry.start + text.slice(entry.start, end).search(/\S|$/);
    if (target.kind === "declaration" && !documentation && !internal && groups.length + copies.length === 0) return;

    const from = positionAt(comment, start);
    const to = positionAt(comment, start + text.slice(start, end).trimEnd().length);
    const { unit, rest, suspect } = takeUnit(documentation?.brief ?? []);
    entries.push({
      type: "docs",
      target,
      docs: documentation,
      copies,
      internal: internal && { docs: internal.finish(comment.range), copies: internal.copies },
      measured: unit && { brief: rest, unit },
      unitProblem: suspect === null ? null : unitProblem(suspect, documentation?.brief, entry.docs.briefStart),
      groups,
      ...(subpages.length > 0 ? { subpages } : {}),
      joinedToGroup,
      range: { file: comment.range.file, start: from.offset, end: to.offset, line: from.line, column: from.column, endLine: to.line },
    });
  }

  function addStructure(structure: Structure, { start, end }: Span): number {
    const position = positionAt(comment, start);
    switch (structure.type) {
      case "open":
      case "close":
        finishEntry(start);
        entries.push({ type: structure.type, ...position });
        if (structure.type === "close") end = skipLabel(end);
        entry = newEntry(end, structure.type === "open");
        break;
      case "ingroup":
        entry.groups.push(...structure.ids.map((id) => ({ id, ...position })));
        break;
      case "copy":
        docs().copies.push({ kind: structure.kind, ref: structure.ref, at: docs().body.length, ...position });
        if (structure.kind !== "copydetails") docs().sealed = true;
        break;
      case "internal":
        entry.internal ??= new DocsBuilder();
        break;
      default:
        // As in Doxygen, what comes before the first of these commands belongs to it too.
        if (entry.target.kind !== "declaration") {
          finishEntry(start);
          entry = newEntry(start, false);
        }
        entry.target = targetOf(structure);
    }
    return end;
  }

  /** Goes past a label such as `// end of group` after `@}`, which would else document the next declaration. */
  function skipLabel(start: number): number {
    const next = tokens[countWhere(tokens, (token) => token.start < start)];
    const end = endOfLine(start, next?.start ?? text.length);
    const label = text.slice(start, end).trim();
    if (label === "" || (next && next.type !== "section" && next.type !== "structure" && end === next.start)) return start;
    const suggestion = "Put it in an ordinary comment, or on a line of its own if it documents what follows";
    problems.push(problem("orphan-comment", `"${label}" after @} documents nothing`, suggestion, text.indexOf(label, start)));
    return end;
  }

  // -------------------------------------------------------------- text

  /** Adds text that belongs to no command. */
  function addBody(start: number, end: number): void {
    const builder = docs();
    const from = start + text.slice(start, end).search(/\S|$/);
    const isCode = from < (code[countWhere(code, (span) => span.start <= from) - 1]?.end ?? 0);
    const blocks = isCode ? reader.read(markdown(start, end)) : readText(from, end);
    if (!builder.sealed && builder.candidate === null) {
      const isAnchor = (inline: Inline) => inline.type === "anchor" || (inline.type === "text" && inline.text.trim() === "");
      const first = blocks.findIndex((block) => !(block.type === "paragraph" && block.children.every(isAnchor)));
      if (blocks[first]?.type === "paragraph") {
        builder.candidate = builder.body.length + first;
        if (builder.brief === null) builder.briefStart = from;
      }
      builder.sealed = first >= 0;
    }
    for (const block of blocks) builder.body.push(block);
  }

  /** Adds a command with its text, and returns where that ends. */
  function addSection(section: Section, token: Span, limit: number): number {
    const builder = docs();
    if (section.type === "details") {
      builder.sealed = true;
      return token.end;
    }
    if (section.type === "heading") {
      const { id, level } = section;
      const end = endOfLine(token.end, limit);
      const written = reader.readTitle(markdown(token.end, end));
      const title: Inline[] = written.length > 0 ? written : [{ type: "text", text: id }];
      builder.sealed = true;
      builder.body.push({ type: "heading", level, children: [{ type: "anchor", id, title: plainText(title) }, ...title] });
      return end;
    }
    let from = token.end;
    let title: Inline[] | null = null;
    if (section.type === "note" && section.kind === "par") {
      from = endOfLine(from, limit);
      title = reader.readTitle(markdown(token.end, from));
    }
    const end = endOfParagraph(from, limit);
    from += text.slice(from, end).search(/\S|$/);
    const blocks = readText(from, end, section.type === "note" && section.kind === "see" ? holdNames : undefined);

    if (section.type === "brief") {
      const [first, ...rest] = blocks;
      if (builder.brief === null && first?.type === "paragraph") {
        builder.brief = first.children;
        builder.briefStart = from;
        builder.body.push(...rest);
      } else builder.body.push(...blocks);
      return end;
    }

    builder.sealed = true;
    const { line } = positionAt(comment, token.start);
    switch (section.type) {
      case "param":
      case "tparam": {
        const { names, direction } = section;
        const { description, unit } = describe(blocks, from);
        builder[section.type === "param" ? "params" : "tparams"].push({ names, direction, description, unit, line });
        break;
      }
      case "return": {
        const before = builder.returns;
        // There is place for one unit only. Another one stays in the text.
        const { description, unit } = before?.unit ? { description: blocks, unit: before.unit } : describe(blocks, from);
        builder.returns = { description: [...(before?.description ?? []), ...description], unit };
        break;
      }
      case "retval":
        builder.retvals.push({ value: section.name, description: blocks });
        break;
      case "throws":
        builder.throws.push({ type: section.name, ref: pending(section.name), description: blocks });
        break;
      case "note":
        builder.body.push({ type: "note", kind: section.kind satisfies NoteKind, title: title?.length ? title : null, children: blocks });
    }
    return end;
  }

  /** Reads the text from the first character that is not a space on. */
  function readText(from: number, end: number, prepare = (source: string): string => source): Block[] {
    const indentation = text.slice(lineStarts[countWhere(lineStarts, (at) => at <= from) - 1], from);
    const source = markdown(from, end);
    if (indentation.trim() !== "") return reader.readRest(prepare(dedent(source)));
    // Markdown would take more than three spaces for code.
    if (/^ {0,3}$/.test(indentation)) return reader.read(indentation + prepare(source));
    return reader.read(prepare(source.replace(new RegExp(`\\n[ \\t]{1,${indentation.length}}`, "g"), "\n")));
  }

  /** The text with placeholders for formulas and the like. */
  function markdown(start: number, end: number): string {
    let result = "";
    let from = start;
    for (let index = countWhere(tokens, (token) => token.start < start); index < tokens.length; index++) {
      const token = tokens[index] as Token;
      if (token.start >= end) break;
      if (token.type !== "item") continue;
      if (token.subpage !== undefined) entry.subpages.push({ id: token.subpage, ...positionAt(comment, token.start) });
      result += text.slice(from, token.start) + reader.hold(token.item, text.slice(token.start, token.end));
      from = token.end;
    }
    result += text.slice(from, end);
    if (!enabled) return result;
    // So that Markdown sees no link in `[K]` and no emphasis in `[kg*m*K]`.
    return result.replace(/(?<![\p{L}\p{N}_\]\\!])\[([^[\]]*)\](?![[(:])/gu, (bracket, inner: string) =>
      parseUnit(inner, extraSymbols) ? reader.hold({ display: "inline", value: { type: "text", text: bracket } }, bracket) : bracket);
  }

  /** In the text of `@see`, names between commas are symbols. */
  function holdNames(source: string): string {
    return source.replace(/(?<=^|,)(\s*)((?:operator[-<>=]+|[^\s,()<>]|\([^()]*\)|<[^<>]*>)+?)(?=\.?\s*(?:,|$))/g, (all, space: string, name: string) => {
      if (!isSymbolName(name)) return all;
      const children: Inline[] = [{ type: "text", text: name }];
      return space + reader.hold({ display: "inline", value: { type: "symbol", ref: { ...pending(name), isPlain: true }, children } }, name);
    });
  }

  /** Only for places after the first token. */
  function isInToken(index: number): boolean {
    return index < (tokens[countWhere(tokens, (token) => token.start < index) - 1] as Token).end;
  }

  function endOfLine(start: number, limit: number): number {
    for (let index = start; index < limit; index++) if (text[index] === "\n" && !isInToken(index)) return index;
    return limit;
  }

  /**
   * Where the text of a command ends: at a blank line, a heading or the next command. As in Doxygen, a list goes
   * on after a blank line, and blank lines in code and formulas don't count.
   */
  function endOfParagraph(start: number, limit: number): number {
    let list: number | null = null;
    for (let end = endOfLine(start, limit); end < limit; end = endOfLine(end + 1, limit)) {
      const rest = text.slice(end + 1, limit);
      const indentation = rest.search(/[^ \t]|$/);
      if (/^#{1,6}[ \t]/.test(rest)) return end;
      if (LIST_ITEM.test(rest)) list ??= indentation;
      else if (/^[ \t]*(?:\n|$)/.test(rest)) {
        const next = rest.replace(/^(?:[ \t]*\n)+/, "");
        const goesOn = list !== null && (LIST_ITEM.test(next) || next.search(/[^ \t]|$/) > list);
        if (!goesOn || next.trim() === "") return end;
      }
    }
    return limit;
  }

  // -------------------------------------------------------------- units

  /** Takes a unit from the end of the last paragraph. `from` is where the text starts. */
  function describe(blocks: Block[], from: number): { description: Block[]; unit: Unit | null } {
    const last = blocks.at(-1);
    if (last?.type !== "paragraph") return { description: blocks, unit: null };
    const { unit, rest, suspect } = takeUnit(last.children);
    if (suspect !== null) problems.push(unitProblem(suspect, blocks, from));
    if (!unit) return { description: blocks, unit };
    const kept: Block[] = rest.length > 0 ? [{ type: "paragraph", children: rest }] : [];
    return { description: [...blocks.slice(0, -1), ...kept], unit };
  }

  /** Takes a unit from the end of a paragraph. `suspect` is a bracket that was probably meant to be one. */
  function takeUnit(inlines: Inline[]): { unit: Unit | null; rest: Inline[]; suspect: string | null } {
    const nothing = { unit: null, rest: inlines, suspect: null };
    const last = inlines.at(-1);
    if (!enabled || last?.type !== "text") return nothing;
    const match = /(?<![\p{L}\p{N}_\]])\[([^[\]]*)\](\.?)$/u.exec(last.text);
    if (!match) return nothing;
    const [bracket, inner, stop] = match as unknown as [string, string, string];
    const unit = parseUnit(inner, extraSymbols);
    if (!unit) return { ...nothing, suspect: looksLikeUnit(inner, extraSymbols) ? bracket : null };
    const before = last.text.slice(0, match.index).trimEnd();
    if (before === "" && inlines.length === 1) return { unit, rest: [], suspect: null };
    const text = before + stop;
    return { unit, rest: [...inlines.slice(0, -1), ...(text === "" ? [] : [{ type: "text" as const, text }])], suspect: null };
  }

  /** `content` ends with the bracket, or with it and a full stop, and `from` is where its text starts. */
  function unitProblem(bracket: string, content: unknown, from: number): Problem {
    const written = bracket.replace(/\.$/, "");
    const suggestion = "Write units as in [J/(mol K)], or put the text in backticks if it is not a unit";
    // The same text may stand there several times. Written in another way, as with `&#91;`, it is not found.
    const count = JSON.stringify(content).split(written).length - 1;
    const pattern = new RegExp(written.replace(/[[\]()^*.]/g, "\\$&").replace(/\s+/g, "\\s+"), "g");
    pattern.lastIndex = from;
    let at = from;
    for (let index = 0; index < count; index++) at = pattern.exec(text)?.index ?? from;
    return problem("unit-suspect", `${written} looks like a unit, but is not one`, suggestion, at);
  }
}

const LIST_ITEM = /^[ \t]*(?:[-*+]|\d{1,9}[.)])[ \t]/;

/**
 * Replaces items by letters, so that Markdown sees words of the same length in their place. Items with a mistake keep
 * their lines: they may only be part of indented code, and then they don't go as far as it seems.
 */
function mask(text: string, { tokens, mistakes }: { tokens: Token[]; mistakes: Mistake[] }): string {
  const wrong = new Set(mistakes.map(({ at }) => at));
  const parts: string[] = [];
  let from = 0;
  for (const { type, start, end } of tokens) {
    if (type !== "item") continue;
    parts.push(text.slice(from, start), text.slice(start, end).replace(wrong.has(start) ? /[^\n]/g : /[^]/g, "x"));
    from = end;
  }
  return parts.join("") + text.slice(from);
}

/** Removes the indentation that the lines after the first share. */
function dedent(text: string): string {
  const [first = "", ...lines] = text.split("\n");
  const shared = Math.min(...lines.filter((line) => line.trim() !== "").map((line) => line.search(/[^ \t]/)));
  return [first, ...lines.map((line) => line.slice(shared))].join("\n");
}

function targetOf(structure: Extract<Structure, { type: "group" | "name" | "page" | "file" | "namespace" }>): EntryTarget {
  switch (structure.type) {
    case "group": {
      const { command, id, title } = structure;
      return { kind: "group", command, id, title };
    }
    case "name":
      return { kind: "name", title: structure.title };
    case "page":
      return { kind: "page", id: structure.id, title: structure.title };
    case "file":
      return { kind: "file", name: structure.name === "" ? null : structure.name };
    case "namespace":
      return { kind: "namespace", name: structure.name };
  }
}
