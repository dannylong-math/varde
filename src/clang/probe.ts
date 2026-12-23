/**
 * libclang doesn't show what is inside some parts of a declaration: a whole variable template, the condition of
 * `noexcept`, the template arguments of a function specialisation, and a few others. To find out what the names
 * there refer to, this parses the headers once more in memory, with a small function added after each such
 * declaration that has a copy of that part in it. Clang then resolves the names in the same scope as the original.
 */
import type { Cursor, Libclang, Location, TranslationUnit } from "./ffi.ts";
import { collectReferences } from "./references.ts";
import type { HeaderFacts, Locate } from "./references.ts";
import { Source } from "./source.ts";
import type { Fragment, Range, Shape } from "./syntax.ts";

const PROBE = "varde_probe_";
/** Not allowed on a local variable. */
const NOT_LOCAL = new Set(["inline", "extern", "thread_local", "constinit"]);
/** Without `auto` for the type that a function returns. */
const OLD_STANDARD = /^-std=(c|gnu)\+\+(98|03|0x|11)$/;
const CONTAINERS = new Set([
  "Namespace", "LinkageSpec", "ClassDecl", "StructDecl", "UnionDecl", "ClassTemplate", "ClassTemplatePartialSpecialization",
]);

interface Insertion {
  /** Where in the original text. */
  at: number;
  text: string;
  /** Where the copied tokens are in `text`, and where they came from. */
  copies: { at: number; length: number; original: number }[];
}

export class Probes {
  readonly #insertions = new Map<HeaderFacts, Insertion[]>();
  /** Whether Clang can leave out all other functions' bodies, which is faster. It reads those that return `auto`. */
  readonly #canSkip: boolean;
  #count = 0;

  constructor(args: readonly string[]) {
    this.#canSkip = !args.some((arg) => OLD_STANDARD.test(arg));
  }

  /** Adds functions for the fragments of a declaration with names in them that are still unknown. */
  add(facts: HeaderFacts, shape: Shape, fragments: readonly Fragment[], isTag: boolean): void {
    // Outside the class, its members would not be found, or something else with the same name.
    if (shape.isQualified) return;
    const { tokens } = facts;
    const isUnknown = (i: number): boolean => {
      const { kind, start } = tokens.at(i);
      return kind === "identifier" && !facts.references.has(start) && !facts.macros.has(start);
    };
    for (const fragment of fragments) {
      // Of a variable template, not even the parameters are known.
      if (fragment.kind === "variable" || list(fragment.range).some(isUnknown)) this.#insert(facts, shape, fragment, isTag);
    }
  }

  #insert(facts: HeaderFacts, shape: Shape, { kind, range }: Fragment, isTag: boolean): void {
    const { tokens } = facts;
    const [, end] = shape.range;
    // After the statement, which may have more declarators. Those of a class come after its `}`.
    let last = end - 1;
    while (last < tokens.list.length - 1 && tokens.text(last) !== ";" && (isTag || tokens.text(last) !== "}")) last = Math.max(tokens.partner(last), last) + 1;
    const insertion: Insertion = { at: tokens.at(last).end, text: " ", copies: [] };
    const copy = (indexes: readonly number[]): void => {
      for (const i of indexes) {
        const { text, start } = tokens.at(i);
        insertion.copies.push({ at: insertion.text.length, length: text.length, original: start });
        insertion.text += `${text} `;
      }
    };
    // Tokens such as `>` `>` may end up apart, which means the same.
    if (shape.templateParams.length > 0) copy(list([shape.range[0], shape.bodyStart]));
    insertion.text += `${this.#canSkip ? "auto" : "void"} ${PROBE}${this.#count++}`;
    if (kind === "parameter") {
      insertion.text += "(";
      copy(list(range));
      insertion.text += ") {}";
    } else if (kind === "variable") {
      insertion.text += "() { ";
      copy(list(range).filter((i) => !NOT_LOCAL.has(tokens.text(i))));
      insertion.text += "; }";
    } else {
      if (shape.paramList) copy(list(shape.paramList));
      else insertion.text += "()";
      insertion.text += "{ (void)sizeof(";
      copy(list(range));
      insertion.text += "); }";
    }
    const insertions = this.#insertions.get(facts) ?? [];
    insertions.push(insertion);
    this.#insertions.set(facts, insertions);
  }

  /**
   * Parses the headers with the functions in them, and records what it learns in the `HeaderFacts`. False if there were
   * none. `main` includes the same headers as before, because one can need what an earlier one declares.
   */
  run(library: Libclang, args: readonly string[], unsaved: Readonly<Record<string, string>>, main: string, locate: Locate): boolean {
    if (this.#insertions.size === 0) return false;
    const changed = new Map([...this.#insertions].map(([facts, insertions]) => [facts, applyInsertions(facts, insertions)]));
    const texts = Object.fromEntries([...changed].map(([facts, { source }]) => [facts.clangPath, source.text]));
    library.parse({ file: main, args, unsaved: { ...unsaved, ...texts }, preprocessing: false, skipFunctionBodies: this.#canSkip }, (unit) => {
      const locateOriginal = (location: Location): ReturnType<Locate> => {
        const found = locate(location);
        const copy = found && changed.get(found.facts);
        // `locate` has used the wrong text to convert the offset.
        if (!copy) return found;
        const index = copy.original(copy.source.index(location.offset));
        return index === null ? null : { facts: found.facts, index };
      };
      this.#visit(unit, unit.root(), locateOriginal);
    });
    return true;
  }

  #visit(unit: TranslationUnit, parent: Cursor, locate: Locate): void {
    for (const cursor of unit.children(parent)) {
      if (unit.spelling(cursor).startsWith(PROBE)) collectProbe(unit, cursor, locate);
      else if (CONTAINERS.has(unit.kind(cursor)) && !unit.isInSystemHeader(cursor)) this.#visit(unit, cursor, locate);
    }
  }
}

function collectProbe(unit: TranslationUnit, probe: Cursor, locate: Locate): void {
  collectReferences(unit, locate, probe);
  for (const child of unit.children(probe)) {
    if (unit.kind(child) === "CompoundStmt") collectReferences(unit, locate, child);
  }
}

function applyInsertions(facts: HeaderFacts, insertions: Insertion[]): { source: Source; original: (index: number) => number | null } {
  // Several insertions can be at the same place; the sort is stable.
  insertions.sort((a, b) => a.at - b.at);
  const { text, path } = facts.source;
  let changed = "";
  let previous = 0;
  const starts: number[] = [];
  for (const { at, text: inserted } of insertions) {
    changed += text.slice(previous, at);
    starts.push(changed.length);
    changed += inserted;
    previous = at;
  }
  changed += text.slice(previous);
  /** Null for text that is not from the original. */
  const original = (index: number): number | null => {
    const n = starts.findLastIndex((start) => start <= index);
    if (n < 0) return index;
    const { at, text: inserted, copies } = insertions[n] as Insertion;
    const offset = index - (starts[n] as number);
    if (offset >= inserted.length) return at + offset - inserted.length;
    const copy = copies.find((c) => c.at <= offset && offset < c.at + c.length);
    return copy ? copy.original + offset - copy.at : null;
  };
  return { source: new Source(path, changed), original };
}

const list = ([start, end]: Range): number[] => Array.from({ length: Math.max(0, end - start) }, (_, n) => start + n);
