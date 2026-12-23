/**
 * Finds out what each documentation comment is about, by position: SPEC.md sections 4.3, 4.4 and 7.6.
 *
 * A comment belongs to the declaration that starts right after it. Ordinary comments, preprocessor directives,
 * code that the preprocessor skipped and `public:` may stand in between, as in Doxygen, but no other code. A comment
 * with `<` belongs to what ends right before it. A comment that fits nowhere is reported, never guessed.
 */
import type { Problem, RuleName } from "../model.ts";
import type { Param, RawDecl, RawUsing, Requirement, SourceRange, SymbolKind, TemplateParam } from "../raw.ts";
import type { DocsEntry, ParsedComment } from "../comments/parse.ts";
import { countWhere, type DocComment, type Position } from "../comments/scan.ts";
import { hasDocs } from "./entities.ts";
import { isInline } from "./inline.ts";
import { push } from "./tree.ts";
import type { SourceText } from "./source.ts";

/** One comment, or a part of it, about something. */
export interface Part {
  entry: DocsEntry;
  comment: DocComment;
  /** The innermost class, enum or namespace around the comment; null in the global scope. */
  scope: RawDecl | null;
  /** Set when it documents a parameter, by standing next to it. */
  param?: { name: string; isTemplate: boolean };
  /** Other ways to write the names of parameters, for comments of another declaration than the one that is shown. */
  names?: { params: ReadonlyMap<string, string>; tparams: ReadonlyMap<string, string> };
}

/** What several comments make together: a group, or a page from comments. `parents` are the groups that it is in. */
export interface GroupDraft {
  id: string;
  title: string;
  parts: Part[];
  parents: { id: string; position: Position; file: string }[];
  location: SourceRange;
}

export interface SectionDraft {
  id: string;
  title: string;
  part: Part;
  scope: RawDecl | null;
  location: SourceRange;
  /** What belongs to it, unless the scope ends before. */
  block: Pick<Block, "start" | "end">;
}

export interface Membership {
  /** From a block around the declaration. An own `@ingroup` replaces them. */
  groups: { id: string; position: Position; file: string }[];
  section: string | null;
  /** Whether it stands in the class or namespace that it belongs to, unlike `void A::f() {}`. */
  isHome: boolean;
  /** Id of the class that a friend is declared in. */
  friendOf: string | null;
}

/** The comments about a using declaration in a class, and the id of the `@name` block around it. */
export interface UsingPlace {
  parts: Part[];
  section: string | null;
}

export interface Attachments {
  decls: Map<RawDecl, Part[]>;
  requirements: Map<Requirement, Part[]>;
  usings: Map<RawUsing, UsingPlace>;
  /** By full name. */
  namespaces: Map<string, Part[]>;
  /** By path. */
  files: Map<string, Part[]>;
  groups: Map<string, GroupDraft>;
  /** From `@page` and `@mainpage`, by id. */
  texts: Map<string, GroupDraft>;
  sections: SectionDraft[];
  memberships: Map<RawDecl, Membership>;
  problems: Problem[];
}

export interface AnnotatedFile {
  source: SourceText;
  /** In the order of the file. */
  decls: RawDecl[];
  usings: RawUsing[];
  parsed: ParsedComment[];
}

const SCOPES: ReadonlySet<SymbolKind> = new Set(["namespace", "class", "struct", "union", "enum"]);
const TAGS: ReadonlySet<SymbolKind> = new Set(["class", "struct", "union", "enum"]);

/** What stands between two `@{ ... @}`, or after an `@name` without them. */
interface Block {
  scope: RawDecl | null;
  start: number;
  end: number;
  /** Where its `@{` is; null without one. */
  brace: Position | null;
  /** From `@defgroup`. */
  group: string | null;
  /** From an `@ingroup` in the comment that opens the block. */
  groups: Membership["groups"];
  section: string | null;
}

type Target =
  | { decl: RawDecl; param?: NonNullable<Part["param"]> }
  | { requirement: Requirement }
  | { using: RawUsing }
  /** Why there is none, and what to do. */
  | { orphan: string; suggestion: string };

export function attachComments(files: readonly AnnotatedFile[]): Attachments {
  const result: Attachments = {
    decls: new Map(), requirements: new Map(), usings: new Map(), namespaces: new Map(), files: new Map(), groups: new Map(), texts: new Map(), sections: [],
    memberships: new Map(), problems: [],
  };
  for (const file of files) new FileAttacher(file, files, result).attach();
  return result;
}

/** Finds the innermost of some ranges that are in the order of their starts, without looking at all of them. */
class Nesting<T extends { range: SourceRange }> {
  readonly #items: readonly T[];
  /** For each item, the last one before it that ends at the same place or later; -1 if there is none. */
  readonly #outer: number[] = [];

  constructor(items: readonly T[]) {
    this.#items = items;
    for (const [i, { range }] of items.entries()) {
      let outer = i - 1;
      while (outer >= 0 && (items[outer] as T).range.end < range.end) outer = this.#outer[outer] as number;
      this.#outer.push(outer);
    }
  }

  around(offset: number, except?: SourceRange): T | undefined {
    let i = countWhere(this.#items, ({ range }) => range.start < offset) - 1;
    while (i >= 0) {
      const item = this.#items[i] as T;
      if (offset < item.range.end && item.range !== except) return item;
      i = this.#outer[i] as number;
    }
    return undefined;
  }
}

class FileAttacher {
  readonly #file: AnnotatedFile;
  readonly #all: readonly AnnotatedFile[];
  readonly #result: Attachments;
  readonly #scopes: Nesting<RawDecl>;
  readonly #decls: Nesting<RawDecl>;
  /** In the order of the file. */
  readonly #macros: RawDecl[];
  /** All others, by where they start, and in the order of their ends. */
  readonly #byStart = new Map<number, RawDecl[]>();
  readonly #byEnd: RawDecl[];
  readonly #blocks: Block[] = [];
  /** The blocks that are still open. */
  #open: Block[] = [];

  constructor(file: AnnotatedFile, all: readonly AnnotatedFile[], result: Attachments) {
    this.#file = file;
    this.#all = all;
    this.#result = result;
    this.#scopes = new Nesting(file.decls.filter(({ kind }) => SCOPES.has(kind)));
    this.#decls = new Nesting(file.decls);
    this.#macros = file.decls.filter(({ kind }) => kind === "macro");
    const others = file.decls.filter(({ kind }) => kind !== "macro");
    for (const decl of others) push(this.#byStart, decl.range.start, decl);
    this.#byEnd = others.toSorted((a, b) => a.range.end - b.range.end);
  }

  attach(): void {
    const { decls, usings, parsed, source } = this.#file;
    for (const using of usings) this.#result.usings.set(using, { parts: [], section: null });
    /** A group whose `@{` may still follow. */
    let head: { group: string; end: number } | null = null;
    for (const { comment, entries } of parsed) {
      const scope = this.#scopeAt(comment.range.start);
      entries.forEach((entry, index) => {
        if (entry.type === "docs") {
          this.#leave(entry.range.start);
          const part: Part = { entry, comment, scope };
          const { target } = entry;
          if (target.kind === "group") head = { group: this.#group(part, target), end: comment.range.end };
          else if (target.kind === "page") this.#collect(part, target, this.#result.texts, "page");
          else if (target.kind === "name") this.#name(part, target.title);
          else if (target.kind === "namespace") add(this.#result.namespaces, target.name.replace(/^::/, ""), part);
          else if (target.kind === "file") this.#fileDocs(part, target.name);
          else if (entries[index + 1]?.type !== "open" || !isOnlyGroups(entry)) {
            if (this.#isAboutFile(part)) this.#fileDocs(part, null);
            else this.#declaration(part);
          }
        } else if (entry.type === "close") this.#close(entry, scope);
        else {
          this.#leave(entry.offset);
          const previous = entries[index - 1];
          const opener = previous?.type === "docs" && isOnlyGroups(previous) ? previous.groups : [];
          const isNext = (end: number): boolean => source.nextCode(end) >= comment.range.start;
          const named = this.#open.at(-1);
          if (named && !named.brace && isSame(named.scope, scope) && isNext(named.start)) named.brace = entry;
          else {
            const group = head && isNext(head.end) ? head.group : null;
            this.#openBlock({ scope, start: entry.offset, brace: entry, group, groups: positioned(opener, source), section: null });
          }
          head = null;
        }
      });
    }
    this.#leave(source.text.length);
    for (const block of this.#open) {
      if (block.brace) this.#problem("group-unbalanced", "@{ without @}", "Close the block with /// @}", block.brace);
    }
    for (const decl of decls) this.#result.memberships.set(decl, this.#membership(decl));
    for (const using of usings) {
      const { start } = using.range;
      (this.#result.usings.get(using) as UsingPlace).section = this.#blocksAround(start, this.#scopeAt(start)).findLast(({ section }) => section !== null)?.section ?? null;
    }
  }

  // -------------------------------------------------------------- blocks

  #openBlock(block: Omit<Block, "end">): Block {
    const opened = { ...block, end: this.#file.source.text.length };
    this.#blocks.push(opened);
    this.#open.push(opened);
    return opened;
  }

  /** Ends the blocks of `@name` without braces whose scope ended before this place. */
  #leave(offset: number): void {
    for (let last = this.#open.at(-1); last && !last.brace && last.scope && last.scope.range.end <= offset; last = this.#open.at(-1)) {
      last.end = last.scope.range.end;
      this.#open.pop();
    }
  }

  /** Ends an `@name` without braces in this scope. */
  #endName(offset: number, scope: RawDecl | null): void {
    const last = this.#open.at(-1);
    if (!last || last.brace || !isSame(last.scope, scope)) return;
    last.end = offset;
    this.#open.pop();
  }

  #close(position: Position, scope: RawDecl | null): void {
    this.#leave(position.offset);
    this.#endName(position.offset, scope);
    const block = this.#open.at(-1);
    // Without a brace, it is an @name in another scope, which goes on.
    if (!block?.brace) {
      this.#problem("group-unbalanced", "@} without @{", "Remove it, or open the block with /// @{", position);
      return;
    }
    this.#open.pop();
    block.end = position.offset;
    if (isSame(block.scope, scope)) return;
    const { line } = block.brace;
    this.#problem("group-unbalanced", `@} closes the @{ of line ${line}, which is in another scope`, "Put both in the same scope", position);
  }

  #name(part: Part, title: string): void {
    const { entry, scope } = part;
    this.#endName(entry.range.start, scope);
    const { sections } = this.#result;
    const base = `${scope?.qualifiedName ?? ""}@${title}`;
    const count = sections.filter(({ id }) => id === base || id.startsWith(`${base}~`)).length;
    const id = count === 0 ? base : `${base}~${count + 1}`;
    const block = this.#openBlock({
      scope, start: part.comment.range.end, brace: null, group: null, groups: positioned(entry.groups, this.#file.source), section: id,
    });
    sections.push({ id, title, part, scope, location: entry.range, block });
  }

  #group(part: Part, { command, id, title }: { command: string; id: string; title: string }): string {
    // Only @addtogroup may have another title.
    return this.#collect(part, { id, title }, this.#result.groups, command === "defgroup" ? "group" : null);
  }

  /** Adds a comment to its group or page. `word` is what to call that if it has another title already; null to say nothing. */
  #collect(part: Part, { id, title }: { id: string; title: string }, drafts: Map<string, GroupDraft>, word: "group" | "page" | null): string {
    const { entry } = part;
    const parents = positioned(entry.groups, this.#file.source);
    const around = this.#open.findLast(({ group }) => group !== null)?.group;
    if (parents.length === 0 && around !== undefined && around !== null && around !== id) {
      parents.push({ id: around, position: this.#file.source.position(entry.range.start), file: entry.range.file });
    }
    const known = drafts.get(id);
    if (!known) {
      drafts.set(id, { id, title, parts: [part], parents, location: entry.range });
      return id;
    }
    known.parts.push(part);
    known.parents.push(...parents);
    if (word !== null && title !== "" && known.title !== "" && title !== known.title) {
      const message = `The ${word} ${id} already has the title "${known.title}"`;
      this.#problem("malformed-command", message, word === "group" ? "Use @addtogroup without a title to add to it" : "Leave the title out to add to the page", this.#file.source.position(entry.range.start));
    }
    if (known.title === "") Object.assign(known, { title, location: entry.range });
    return id;
  }

  #membership(decl: RawDecl): Membership {
    const { start } = decl.range;
    const scope = this.#scopeAt(start, decl);
    const around = this.#blocksAround(start, scope);
    const inner = around.findLast(({ group, groups }) => group !== null || groups.length > 0);
    const position = this.#file.source.position(start);
    const isHome = (scope?.id ?? null) === decl.parent;
    return {
      isHome,
      groups: inner ? (inner.group === null ? inner.groups : [{ id: inner.group, position, file: decl.range.file }]) : [],
      friendOf: decl.isFriend ? (scope as RawDecl).id : null,
      section: ((isHome || decl.isFriend) && around.findLast(({ section }) => section !== null)?.section) || null,
    };
  }

  /** The blocks of this scope that a place is in, from the outside in. */
  #blocksAround(start: number, scope: RawDecl | null): Block[] {
    return this.#blocks.filter((block) => isSame(block.scope, scope) && block.start <= start && start < block.end);
  }

  #scopeAt(offset: number, except?: RawDecl): RawDecl | null {
    return this.#scopes.around(offset, except?.range) ?? null;
  }

  // -------------------------------------------------------------- targets

  #fileDocs(part: Part, name: string | null): void {
    const paths = this.#all.map(({ source }) => source.path);
    const own = this.#file.source.path;
    const found = name === null ? [own] : paths.filter((path) => path === name || path.endsWith(`/${name}`));
    // The file itself wins from others with the same name.
    const path = found.includes(own) ? own : found.length === 1 ? found[0] : undefined;
    if (path !== undefined) {
      add(this.#result.files, path, part);
      // What the file says about itself comes first.
      this.#result.files.set(path, sortBy(this.#result.files.get(path) as Part[], ({ entry }) => Number(entry.range.file !== path)));
    }
    else {
      const message = found.length === 0 ? `There is no file ${name}` : `Several files are called ${name}`;
      this.#problem("orphan-comment", message, "Write @file without a name, for the file that the comment is in", startOfEntry(part.entry));
    }
  }

  /**
   * Whether a comment opens the file, with an `#include` or another documentation comment between it and the first
   * declaration. Doxygen wants `@file` here, and otherwise takes it for one more comment about the declaration.
   */
  #isAboutFile(part: Part): boolean {
    const { trailing, range } = part.comment;
    const { source, parsed } = this.#file;
    // Text after `@{` is about the group, or about what follows.
    if (part.entry.joinedToGroup || part.comment !== source.comments[0] || trailing || source.directiveAt(range.start) || !hasDocs(part) || isAboutDeclaration(part.entry) || source.previousCode(range.start) > 0) return false;
    const next = Math.min(source.nextCode(range.end), this.#macroAfter(range.end)?.range.start ?? Infinity);
    const other = parsed.find(({ comment, entries }) => comment.range.start >= range.end && !entries.every(isAddition))?.comment.range;
    // Without an empty line, a `//` comment between two others doesn't separate them.
    if (other && other.start < next) {
      const between = source.text.slice(range.end, other.start);
      return !/^\s*\/[/*]/.test(between) || /\n[ \t]*\r?\n/.test(between);
    }
    return /^[ \t]*#[ \t]*include\b/m.test(source.uncommented.slice(range.end, next));
  }

  #declaration(part: Part): void {
    const { comment, entry } = part;
    const target = this.#onDirective(comment.range) ?? (comment.trailing ? this.#before(comment.range) : this.#after(comment.range));
    if (entry.joinedToGroup) {
      // With another comment before the declaration, such as one with @}, this one is not about that.
      const next = this.#file.source.nextCode(comment.range.end);
      const isApart = this.#file.source.comments.some(({ range }) => range.start >= comment.range.end && range.start < next);
      const group = "orphan" in target || isApart ? this.#result.groups.get(this.#open.at(-1)?.group ?? "") : undefined;
      if (group) {
        group.parts.push(part);
        return;
      }
      const message = "Doxygen adds this comment to the group, because no blank line separates it from @{";
      this.#problem("family-first-member", message, "Put a blank line after the line with @{", startOfEntry(entry));
    }
    const namespace = "orphan" in target && !comment.trailing ? this.#namespaceAfter(comment.range.end) : null;
    if (namespace !== null) add(this.#result.namespaces, namespace, part);
    else if ("decl" in target) add(this.#result.decls, target.decl, target.param ? { ...part, param: target.param } : part);
    else if ("using" in target) {
      (this.#result.usings.get(target.using) as UsingPlace).parts.push(part);
      const [group] = positioned(entry.groups, this.#file.source);
      if (group) this.#problem("malformed-command", "@ingroup does nothing for a using declaration, which is only shown in its class", "Remove it, or write it in the comment of the class", group.position);
    }
    else if ("requirement" in target) add(this.#result.requirements, target.requirement, part);
    else this.#problem("orphan-comment", target.orphan, target.suggestion, startOfEntry(entry));
  }

  /** The next macro. The comment that opens a file stands before its include guard, and is not about that. */
  #macroAfter(offset: number): RawDecl | undefined {
    const { guard } = this.#file.source;
    const isGuard = ({ range }: RawDecl): boolean => guard !== null && guard.start <= range.start && range.start < guard.end;
    const index = countWhere(this.#macros, ({ range }) => range.start < offset);
    return this.#macros[index] && isGuard(this.#macros[index]) ? this.#macros[index + 1] : this.#macros[index];
  }

  /** For a comment on the line of a directive: the macro that this defines. Null for other comments. */
  #onDirective({ start }: SourceRange): Target | null {
    const directive = this.#file.source.directiveAt(start);
    if (!directive) return null;
    const macro = this.#macros[countWhere(this.#macros, ({ range }) => range.start < start) - 1];
    if (macro && macro.range.start >= directive.start) return { decl: macro };
    return {
      orphan: "This comment is on the line of a preprocessor directive, which can't be documented",
      suggestion: "Put it on a line of its own before the declaration that it documents, or write an ordinary comment with //",
    };
  }

  /** What starts after a comment. */
  #after({ start, end }: SourceRange): Target {
    const { source } = this.#file;
    let next = source.nextCode(end);
    const access = /(?:(?:public|protected|private)\s*:(?!:)\s*)+/y;
    access.lastIndex = next;
    if (access.test(source.code)) next = source.nextCode(access.lastIndex);
    const around = this.#decls.around(start);

    const macro = this.#macroAfter(end);
    if (macro && macro.range.start < next) return { decl: macro };
    const decl = choose(this.#byStart.get(next) ?? []);
    if (decl) return { decl };
    const using = this.#file.usings.find(({ range }) => range.start === next);
    if (using) return { using };
    const nearby = around && this.#inside(around, start, ({ range }) => range.start === next);
    return nearby ?? {
      orphan: "No declaration that can be documented follows this comment",
      suggestion: "Add @file if it is about the file, or write an ordinary comment with //",
    };
  }

  /**
   * The full name of the namespace that opens right after a comment, in a file that Clang has not read: one with only
   * documentation can have `namespace a {}` to say what a comment is about.
   */
  #namespaceAfter(end: number): string | null {
    const { source, decls } = this.#file;
    if (decls.length > 0) return null;
    const next = source.nextCode(end);
    const open: (string | null)[] = [];
    for (const { 0: text, 1: name, index } of source.code.matchAll(/\bnamespace\s+([\w:]+)\s*\{|[{}]/g)) {
      if (index > next) break;
      if (index === next && name !== undefined) return [...open.filter((one) => one !== null), name].join("::");
      if (text === "}") open.pop();
      else open.push(name ?? null);
    }
    return null;
  }

  /** What ends before a comment. */
  #before({ start }: SourceRange): Target {
    const { source } = this.#file;
    const previous = source.previousCode(start);
    const isBetween = (from: number, pattern: RegExp): boolean => from <= start && pattern.test(source.code.slice(from, start));
    const first = source.previousCode(start, /[\s;,]/);
    const ended = this.#byEnd.slice(countWhere(this.#byEnd, ({ range }) => range.end < first), countWhere(this.#byEnd, ({ range }) => range.end <= previous));
    // Of several, the one that starts last: in `struct { int x; } point;`, that is not the class.
    const decl = ended.toSorted((a, b) => a.range.start - b.range.start).at(-1);
    if (decl) return { decl };
    const using = this.#file.usings.findLast(({ range }) => range.end >= first && range.end <= previous);
    if (using) return { using };
    const around = this.#decls.around(start);
    const nearby = around && this.#inside(around, start, ({ range }) => isBetween(range.end, /^[\s,;]*$/));
    return nearby ?? {
      orphan: "There is no declaration before this comment that it can document",
      suggestion: "Remove the < to document what follows, or write an ordinary comment with //",
    };
  }

  /** For a comment within a declaration: a parameter or a requirement, or else the declaration itself. */
  #inside(decl: RawDecl, offset: number, isNext: (item: { range: SourceRange }) => boolean): Target | null {
    const requirement = decl.requirements.findLast(isNext);
    if (requirement) return { requirement };
    const inTemplate = decl.templateParams.findLast(isNext);
    const param: Param | TemplateParam | undefined = inTemplate ?? decl.params.findLast(isNext);
    if (param) {
      if (param.name !== null) return { decl, param: { name: param.name, isTemplate: param === inTemplate } };
      return { orphan: "This comment is about a parameter without a name", suggestion: "Name the parameter" };
    }
    if (isInBrackets(this.#file.source.code.slice(decl.range.start, offset)) || this.#isOpenedByMacro(decl, offset)) {
      if (decl.kind === "namespace") return null;
      const name = decl.name === "" ? `this ${decl.kind}` : decl.qualifiedName;
      return {
        orphan: `This comment is inside ${name}, but not next to a declaration`,
        suggestion: `Put it before the declaration that it documents, or write an ordinary comment with //`,
      };
    }
    return { decl };
  }

  /** Whether a macro before this place has opened a scope or body, as in `BEGIN_NAMESPACE`, so that no bracket shows it. */
  #isOpenedByMacro({ id, kind, range, nameRange, isAnonymous, signature }: RawDecl, offset: number): boolean {
    if (offset < nameRange.end) return false;
    // In `FIELD(int, x) /**< The size. */;`, nothing is open any more.
    if (kind !== "namespace" && /^[\s;,]*$/.test(this.#file.source.code.slice(offset, range.end))) return false;
    // Something without a name has its keyword there.
    if (isAnonymous) return !SCOPES.has(this.#file.source.code.slice(nameRange.start, nameRange.end) as SymbolKind);
    return !signature.some((token) => token.kind === "symbol" && token.target === id);
  }

  #problem(rule: RuleName, message: string, suggestion: string, { line, column }: { line: number; column: number }): void {
    this.#result.problems.push({ rule, severity: "warning", message, suggestion, file: this.#file.source.path, line, column });
  }
}

/** A namespace that is closed and opened again, as by a macro around an `#include`, is the same scope. */
const isSame = (one: RawDecl | null, other: RawDecl | null): boolean => one?.id === other?.id;

const startOfEntry = ({ range }: DocsEntry): { line: number; column: number } => range;

const add = <K>(map: Map<K, Part[]>, key: K, part: Part): void => push(map, key, part);

const sortBy = <T>(items: readonly T[], rank: (item: T) => number): T[] => items.toSorted((a, b) => rank(a) - rank(b));

/** Only `@ingroup`. With `@{` after it, it is about the block. */
const isOnlyGroups = ({ target, docs, copies, internal, groups, relates }: DocsEntry): boolean =>
  target.kind === "declaration" && !docs && !internal && copies.length + relates.length === 0 && groups.length > 0;

/** Whether a comment has something that only a declaration can have, such as parameters. */
const isAboutDeclaration = ({ docs, copies, groups, relates }: DocsEntry): boolean =>
  copies.length + groups.length + relates.length > 0 || (docs !== null && docs.params.length + docs.tparams.length + docs.retvals.length + docs.throws.length + Number(docs.returns !== null) > 0);

/** What goes on with the comment before it, such as `@return` without a description of its own, or only marks a block. */
const isAddition = (entry: ParsedComment["entries"][number]): boolean =>
  entry.type !== "docs" || (entry.target.kind === "declaration" && entry.copies.length === 0 && !entry.docs?.brief.length);

const positioned = (groups: DocsEntry["groups"], { path }: SourceText): Membership["groups"] =>
  groups.map(({ id, ...position }) => ({ id, position, file: path }));

/** Of declarations that start in one place, such as `struct A {} a, b;`, the one that a comment before them is about. */
function choose(decls: readonly RawDecl[]): RawDecl | undefined {
  const [first] = decls;
  // In `namespace a::b`, the innermost, but not an inline one: readers see `a` instead of that.
  if (first?.kind === "namespace") return decls.findLast((decl) => !isInline(decl)) ?? decls.at(-1);
  // In `struct { int x; } point;`, the variable: the class has no name to look for.
  if (first?.isAnonymous) return decls[1] ?? first;
  return first;
}

/** Whether a piece of code has opened a bracket that it does not close. */
function isInBrackets(code: string): boolean {
  let depth = 0;
  for (const [text] of code.matchAll(/"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|[()[\]{}]/g)) {
    if ("([{".includes(text)) depth++;
    else if (")]}".includes(text)) depth--;
  }
  return depth > 0;
}

/** For `typedef struct { ... } A;`: the class, which has the same name as the alias. */
export function redirectTypedefs(decls: readonly RawDecl[], attached: Map<RawDecl, Part[]>): void {
  const tags = new Map<string, RawDecl[]>();
  for (const decl of decls) if (TAGS.has(decl.kind)) push(tags, decl.qualifiedName, decl);
  for (const [alias, parts] of [...attached]) {
    if (alias.kind !== "type-alias") continue;
    const own = tags.get(alias.qualifiedName)?.find(({ range }) => range.file === alias.range.file &&
      alias.range.start < range.start && range.end <= alias.range.end);
    if (!own) continue;
    attached.delete(alias);
    attached.set(own, [...parts, ...(attached.get(own) ?? [])]);
  }
}
