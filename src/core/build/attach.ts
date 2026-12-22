/**
 * Finds out what each documentation comment is about, by position: SPEC.md sections 4.3, 4.4 and 7.6.
 *
 * A comment belongs to the declaration that starts right after it. Ordinary comments, preprocessor directives,
 * code that the preprocessor skipped and `public:` may stand in between, as in Doxygen, but no other code. A comment
 * with `<` belongs to what ends right before it. A comment that fits nowhere is reported, never guessed.
 */
import type { Problem, RuleName } from "../model.ts";
import type { Param, RawDecl, Requirement, SourceRange, SymbolKind, TemplateParam } from "../raw.ts";
import type { DocsEntry, ParsedComment } from "../comments/parse.ts";
import type { DocComment, Position } from "../comments/scan.ts";
import { hasDocs } from "./entities.ts";
import type { SourceText } from "./source.ts";

/** One comment, or a part of it, about something. */
export interface Part {
  entry: DocsEntry;
  comment: DocComment;
  /** The innermost class, enum or namespace around the comment; null in the global scope. */
  scope: RawDecl | null;
  /** Set when it documents a parameter, by standing next to it. */
  param?: { name: string; isTemplate: boolean };
}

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
}

export interface Membership {
  /** From a block around the declaration. An own `@ingroup` replaces them. */
  groups: { id: string; position: Position; file: string }[];
  section: string | null;
  /** Whether it stands in the class or namespace that it belongs to, unlike `void A::f() {}`. */
  isHome: boolean;
}

export interface Attachments {
  decls: Map<RawDecl, Part[]>;
  requirements: Map<Requirement, Part[]>;
  /** By full name. */
  namespaces: Map<string, Part[]>;
  /** By path. */
  files: Map<string, Part[]>;
  groups: Map<string, GroupDraft>;
  sections: SectionDraft[];
  memberships: Map<RawDecl, Membership>;
  problems: Problem[];
}

export interface AnnotatedFile {
  source: SourceText;
  /** In the order of the file. */
  decls: RawDecl[];
  parsed: ParsedComment[];
}

const SCOPES: ReadonlySet<SymbolKind> = new Set(["namespace", "class", "struct", "union", "enum"]);
const TAGS: ReadonlySet<SymbolKind> = new Set(["class", "struct", "union", "enum"]);

/** What stands between two `@{ ... @}`, or after an `@name` without them. */
interface Block {
  scope: RawDecl | null;
  start: number;
  end: number;
  hasBraces: boolean;
  /** From `@defgroup`. */
  group: string | null;
  /** From an `@ingroup` in the comment that opens the block. */
  groups: Membership["groups"];
  section: string | null;
}

type Target =
  | { decl: RawDecl; param?: NonNullable<Part["param"]> }
  | { requirement: Requirement }
  /** Why there is none, and what to do. */
  | { orphan: string; suggestion: string };

export function attachComments(files: readonly AnnotatedFile[]): Attachments {
  const result: Attachments = {
    decls: new Map(), requirements: new Map(), namespaces: new Map(), files: new Map(), groups: new Map(), sections: [],
    memberships: new Map(), problems: [],
  };
  for (const file of files) new FileAttacher(file, files, result).attach();
  return result;
}

class FileAttacher {
  readonly #file: AnnotatedFile;
  readonly #all: readonly AnnotatedFile[];
  readonly #result: Attachments;
  readonly #scopes: RawDecl[];
  readonly #blocks: Block[] = [];
  /** The blocks that are still open. */
  #open: Block[] = [];

  constructor(file: AnnotatedFile, all: readonly AnnotatedFile[], result: Attachments) {
    this.#file = file;
    this.#all = all;
    this.#result = result;
    this.#scopes = file.decls.filter(({ kind }) => SCOPES.has(kind));
  }

  attach(): void {
    const { decls, parsed, source } = this.#file;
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
          if (named && !named.hasBraces && named.scope === scope && isNext(named.start)) named.hasBraces = true;
          else {
            const group = head && isNext(head.end) ? head.group : null;
            this.#openBlock({ scope, start: entry.offset, hasBraces: true, group, groups: positioned(opener, source), section: null });
          }
          head = null;
        }
      });
    }
    for (const block of this.#open) {
      if (block.hasBraces) this.#problem("group-unbalanced", "@{ without @}", "Close the block with /// @}", source.position(block.start));
    }
    for (const decl of decls) this.#result.memberships.set(decl, this.#membership(decl));
  }

  // -------------------------------------------------------------- blocks

  #openBlock(block: Omit<Block, "end">): void {
    const opened = { ...block, end: this.#file.source.text.length };
    this.#blocks.push(opened);
    this.#open.push(opened);
  }

  /** Ends the blocks of `@name` without braces whose scope ended before this place. */
  #leave(offset: number): void {
    for (let last = this.#open.at(-1); last && !last.hasBraces && last.scope && last.scope.range.end <= offset; last = this.#open.at(-1)) {
      this.#open.pop();
    }
  }

  /** Ends an `@name` without braces in this scope. */
  #endName(offset: number, scope: RawDecl | null): void {
    const last = this.#open.at(-1);
    if (!last || last.hasBraces || last.scope !== scope) return;
    last.end = offset;
    this.#open.pop();
  }

  #close(position: Position, scope: RawDecl | null): void {
    this.#leave(position.offset);
    this.#endName(position.offset, scope);
    const block = this.#open.pop();
    if (!block) {
      this.#problem("group-unbalanced", "@} without @{", "Remove it, or open the block with /// @{", position);
      return;
    }
    block.end = position.offset;
    if (block.scope === scope) return;
    const { line } = this.#file.source.position(block.start);
    this.#problem("group-unbalanced", `@} closes the @{ of line ${line}, which is in another scope`, "Put both in the same scope", position);
  }

  #name(part: Part, title: string): void {
    const { entry, scope } = part;
    this.#endName(entry.range.start, scope);
    const { sections } = this.#result;
    const base = `${scope?.qualifiedName ?? ""}@${title}`;
    const count = sections.filter(({ id }) => id === base || id.startsWith(`${base}~`)).length;
    const id = count === 0 ? base : `${base}~${count + 1}`;
    sections.push({ id, title, part, scope, location: entry.range });
    this.#openBlock({
      scope, start: part.comment.range.end, hasBraces: false, group: null, groups: positioned(entry.groups, this.#file.source), section: id,
    });
  }

  #group(part: Part, { command, id, title }: { command: string; id: string; title: string }): string {
    const { entry } = part;
    const { groups } = this.#result;
    const parents = positioned(entry.groups, this.#file.source);
    const around = this.#open.findLast(({ group }) => group !== null)?.group;
    if (parents.length === 0 && around !== undefined && around !== null && around !== id) {
      parents.push({ id: around, position: this.#file.source.position(entry.range.start), file: entry.range.file });
    }
    const known = groups.get(id);
    if (!known) {
      groups.set(id, { id, title, parts: [part], parents, location: entry.range });
      return id;
    }
    known.parts.push(part);
    known.parents.push(...parents);
    if (command === "defgroup" && title !== "" && known.title !== "" && title !== known.title) {
      const message = `The group ${id} already has the title "${known.title}"`;
      this.#problem("malformed-command", message, "Use @addtogroup without a title to add to it", this.#file.source.position(entry.range.start));
    }
    if (known.title === "") Object.assign(known, { title, location: entry.range });
    return id;
  }

  #membership(decl: RawDecl): Membership {
    const { start } = decl.range;
    const scope = this.#scopeAt(start, decl);
    const around = this.#blocks.filter((block) => block.scope === scope && block.start <= start && start < block.end);
    const inner = around.findLast(({ group, groups }) => group !== null || groups.length > 0);
    const position = this.#file.source.position(start);
    const isHome = (scope?.id ?? null) === decl.parent;
    return {
      isHome,
      groups: inner ? (inner.group === null ? inner.groups : [{ id: inner.group, position, file: decl.range.file }]) : [],
      section: ((isHome || decl.isFriend) && around.findLast(({ section }) => section !== null)?.section) || null,
    };
  }

  #scopeAt(offset: number, except?: RawDecl): RawDecl | null {
    return this.#scopes.findLast(({ range }) => range.start < offset && offset < range.end && range !== except?.range) ?? null;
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
    const { source, decls } = this.#file;
    if (part.comment !== source.comments[0] || trailing || !hasDocs(part) || source.previousCode(range.start) > 0) return false;
    const macro = decls.find((decl) => decl.kind === "macro" && decl.range.start >= range.end);
    const next = Math.min(source.nextCode(range.end), macro?.range.start ?? Infinity);
    if (source.comments.some((other) => other.range.start >= range.end && other.range.start < next)) return true;
    return /^[ \t]*#[ \t]*include\b/m.test(source.uncommented.slice(range.end, next));
  }

  #declaration(part: Part): void {
    const { comment, entry } = part;
    const target = comment.trailing ? this.#before(comment.range) : this.#after(comment.range);
    if ("decl" in target) add(this.#result.decls, target.decl, target.param ? { ...part, param: target.param } : part);
    else if ("requirement" in target) add(this.#result.requirements, target.requirement, part);
    else this.#problem("orphan-comment", target.orphan, target.suggestion, startOfEntry(entry));
  }

  /** What starts after a comment. */
  #after({ start, end }: SourceRange): Target {
    const { source, decls } = this.#file;
    let next = source.nextCode(end);
    const access = /(?:(?:public|protected|private)\s*:(?!:)\s*)+/y;
    access.lastIndex = next;
    if (access.test(source.code)) next = source.nextCode(access.lastIndex);
    const around = this.#around(start);

    const macro = decls.find((decl) => decl.kind === "macro" && decl.range.start >= end);
    if (macro && macro.range.start < next) return { decl: macro };
    const decl = choose(decls.filter((candidate) => candidate.range.start === next && candidate.kind !== "macro"));
    if (decl) return { decl };
    const nearby = around && this.#inside(around, start, ({ range }) => range.start === next);
    return nearby ?? {
      orphan: "No declaration that can be documented follows this comment",
      suggestion: "Add @file if it is about the file, or write an ordinary comment with //",
    };
  }

  /** What ends before a comment. */
  #before({ start }: SourceRange): Target {
    const { source, decls } = this.#file;
    const previous = source.previousCode(start);
    const isBetween = (from: number, pattern: RegExp): boolean => from <= start && pattern.test(source.code.slice(from, start));
    const ended = decls.filter(({ kind, range }) => kind !== "macro" && range.end <= previous && isBetween(range.end, /^[\s;,]*$/));
    // Of several, the last one: in `struct { int x; } point;`, that is not the class.
    const decl = ended.at(-1);
    const macro = decls.findLast((candidate) => candidate.kind === "macro" && candidate.range.end <= start);
    if (macro && macro.range.end > previous && macro.range.endLine === source.position(start).line) return { decl: macro };
    if (decl) return { decl };
    const around = this.#around(start);
    const nearby = around && this.#inside(around, start, ({ range }) => isBetween(range.end, /^[\s,;]*$/));
    return nearby ?? {
      orphan: "There is no declaration before this comment that it can document",
      suggestion: "Remove the < to document what follows, or write an ordinary comment with //",
    };
  }

  /** The innermost declaration around a place. */
  #around(offset: number): RawDecl | undefined {
    return this.#file.decls.findLast(({ range }) => range.start < offset && offset < range.end);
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
    if (isInBrackets(this.#file.source.code.slice(decl.range.start, offset))) {
      if (decl.kind === "namespace") return null;
      const name = decl.name === "" ? `this ${decl.kind}` : decl.qualifiedName;
      return {
        orphan: `This comment is inside ${name}, but not next to a declaration`,
        suggestion: `Put it before the declaration that it documents, or write an ordinary comment with //`,
      };
    }
    return { decl };
  }

  #problem(rule: RuleName, message: string, suggestion: string, { line, column }: { line: number; column: number }): void {
    this.#result.problems.push({ rule, severity: "warning", message, suggestion, file: this.#file.source.path, line, column });
  }
}

const startOfEntry = ({ range }: DocsEntry): { line: number; column: number } => range;

function add<K>(map: Map<K, Part[]>, key: K, part: Part): void {
  map.set(key, [...(map.get(key) ?? []), part]);
}

const sortBy = <T>(items: readonly T[], rank: (item: T) => number): T[] => items.toSorted((a, b) => rank(a) - rank(b));

/** Only `@ingroup`. With `@{` after it, it is about the block. */
const isOnlyGroups = ({ target, docs, copies, internal, groups }: DocsEntry): boolean =>
  target.kind === "declaration" && !docs && !internal && copies.length === 0 && groups.length > 0;

const positioned = (groups: DocsEntry["groups"], { path }: SourceText): Membership["groups"] =>
  groups.map(({ id, ...position }) => ({ id, position, file: path }));

/** Of declarations that start in one place, such as `struct A {} a, b;`, the one that a comment before them is about. */
function choose(decls: readonly RawDecl[]): RawDecl | undefined {
  const [first] = decls;
  // In `namespace a::b`, the innermost.
  if (first?.kind === "namespace") return decls.at(-1);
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
  for (const [alias, parts] of [...attached]) {
    if (alias.kind !== "type-alias") continue;
    const own = decls.find(({ kind, qualifiedName, range }) =>
      TAGS.has(kind) && qualifiedName === alias.qualifiedName && range.file === alias.range.file &&
      alias.range.start < range.start && range.end <= alias.range.end);
    if (!own) continue;
    attached.delete(alias);
    attached.set(own, [...parts, ...(attached.get(own) ?? [])]);
  }
}
