/**
 * What must be true of every model: SPEC.md section 11.4. A violation is a mistake in varde, not in the headers, so
 * these checks look only at the result and at the input, and use nothing of what happened in between.
 */
import type { Documentation, Model, Problem, SymbolRef } from "../model.ts";
import type { RawDecl, RawProgram, Token } from "../raw.ts";
import type { DocsEntry, ParsedComment } from "../comments/parse.ts";
import type { SourceText } from "./source.ts";
import { textOf } from "./entities.ts";
import { visitDocs } from "./tree.ts";

export interface Evidence {
  program: RawProgram;
  sources: ReadonlyMap<string, SourceText>;
  parsed: readonly ParsedComment[];
  /** The parts of comments that were taken into the documentation of something. */
  used: ReadonlySet<DocsEntry>;
}

/** Not `in`: every plain object also has a `constructor` and a `toString`. */
const has = (record: object, key: string): boolean => Object.hasOwn(record, key);

export function checkInvariants(model: Model, evidence: Evidence): Problem[] {
  return [...checkSymbols(model, evidence.program), ...checkPages(model), ...checkLinks(model), ...checkComments(model, evidence), ...checkSignatures(evidence)];
}

function violation(message: string, place?: { file: string; line: number; column: number }): Problem {
  const { file, line, column } = place ?? { file: null, line: 0, column: 0 };
  return { rule: "invariant", severity: "error", message, suggestion: "This is a mistake in varde. Please report it", file, line, column };
}

/** Each symbol is on exactly one page or in one of the lists of those without: hidden ones and inline namespaces. */
function checkSymbols({ symbols, suppressed, inlineNamespaces = [], pages, placements }: Model, { decls }: RawProgram): Problem[] {
  const hidden = new Map<string, number>();
  for (const { id } of [...suppressed, ...inlineNamespaces]) hidden.set(id, (hidden.get(id) ?? 0) + 1);
  const shown = new Map<string, string[]>();
  for (const { key, symbol, sections } of Object.values(pages)) {
    for (const id of [...(symbol === null ? [] : [symbol]), ...sections.flatMap((section) => section.symbols)]) shown.set(id, [...(shown.get(id) ?? []), key]);
  }
  const all = new Map(decls.map((decl) => [decl.id, decl]));
  const problems = [...all.values()].flatMap(({ id, qualifiedName, range }) => {
    const places = shown.get(id) ?? [];
    const count = hidden.get(id) ?? 0;
    if (places.length + count !== 1) {
      return [violation(`${qualifiedName} is on ${places.length} pages and ${count} times in the list of hidden symbols`, range)];
    }
    if (has(symbols, id) === (count === 1)) return [violation(`${qualifiedName} is hidden and visible, or neither`, range)];
    if (count === 0 && placements[id]?.page !== places[0]) return [violation(`${qualifiedName} is not where its placement says`, range)];
    return [];
  });
  const unknown = [...new Set([...Object.keys(symbols), ...hidden.keys(), ...shown.keys(), ...Object.keys(placements)])].filter((id) => !all.has(id));
  return [...problems, ...unknown.map((id) => violation(`${id} is not in the headers`))];
}

/** Addresses are unique, and lists lead somewhere. */
function checkPages({ pages, placements }: Model): Problem[] {
  const problems: Problem[] = [];
  const paths = new Set<string>();
  for (const [key, page] of Object.entries(pages)) {
    const path = page.path.toLowerCase();
    if (key !== page.key || key !== page.path) problems.push(violation(`The page ${page.path} has the key ${key}`));
    if (paths.has(path)) problems.push(violation(`Two pages have the address ${page.path}, apart from upper and lower case`));
    if (!/^[^/\s]+(?:\/[^/\s]+)*$/.test(page.path)) problems.push(violation(`"${page.path}" can't be an address`));
    paths.add(path);
    for (const child of page.children) if (!has(pages, child)) problems.push(violation(`${page.path} lists ${child}, which does not exist`));
    const anchors = page.sections.map(({ anchor }) => anchor);
    const own = page.sections.flatMap(({ anchor: section, symbols }) =>
      symbols.flatMap((id) => {
        const { anchor = null } = placements[id] ?? {};
        return anchor === null || anchor === section ? [] : [anchor];
      }));
    const seen = new Set<string>();
    const twice = [...anchors, ...own].filter((anchor) => seen.size === seen.add(anchor).size);
    for (const anchor of new Set(twice)) problems.push(violation(`${page.path} has several places #${anchor}`));
  }
  return problems;
}

/** Links lead to something visible, and all names have been looked up. */
function checkLinks({ symbols, groups, namedSections, files, pages, placements }: Model): Problem[] {
  const problems: Problem[] = [];
  const checkTokens = (name: string, lists: readonly (readonly Token[] | null)[]): void => {
    for (const token of lists.flatMap((tokens) => tokens ?? [])) {
      if (token.kind === "symbol" && !has(placements, token.target)) problems.push(violation(`${name} links ${token.text} to something hidden`));
    }
  };
  const checkRef = (name: string, { query, status, target, place }: SymbolRef): void => {
    const isResolved = status === "resolved";
    const isRight = isResolved ? place !== undefined && has(pages, place.page) && (target === null || has(placements, target)) : place === undefined && target === null;
    if (status === "pending" || !isRight) problems.push(violation(`The link ${query} in ${name} leads nowhere`));
  };
  const checkDocs = (name: string, docs: Documentation | null): void => {
    if (!docs) return;
    visitDocs(docs, {
      inline: (node) => {
        if ((node.type === "code" || node.type === "symbol") && node.ref) checkRef(name, node.ref);
      },
    });
    for (const { ref } of docs.throws) checkRef(name, ref);
  };
  for (const symbol of Object.values(symbols)) {
    const { qualifiedName: name, templateParams, params, bases, requirements } = symbol;
    checkTokens(name, [
      symbol.signature, symbol.returnType, symbol.type, ...symbol.constraints, ...bases.map(({ type }) => type),
      ...[...templateParams].flatMap((param) => [param.introducer, param.default]), ...params.flatMap((param) => [param.type, param.default]),
      ...requirements.map(({ tokens }) => tokens),
    ]);
    for (const id of [...bases.map(({ target }) => target), symbol.specializationOf]) {
      if (id !== null && !has(symbols, id)) problems.push(violation(`${name} refers to ${id}, which is hidden`));
    }
    if (symbol.section !== null && !has(namedSections, symbol.section)) problems.push(violation(`${name} is in the block ${symbol.section}, which does not exist`));
    for (const id of symbol.groups) if (!has(groups, id)) problems.push(violation(`${name} is in the group ${id}, which does not exist`));
    checkDocs(name, symbol.docs);
    for (const { docs } of requirements) checkDocs(name, docs);
  }
  for (const { id, parent } of Object.values(namedSections)) {
    if (parent !== null && !has(symbols, parent)) problems.push(violation(`The block ${id} is in something hidden`));
  }
  for (const { id, docs } of [...Object.values(groups), ...Object.values(namedSections)]) checkDocs(id, docs);
  for (const { path, docs } of Object.values(files)) checkDocs(path, docs);
  return problems;
}

/** Each documentation comment is about something, or reported. */
function checkComments({ problems }: Model, { parsed, used }: Evidence): Problem[] {
  return parsed.flatMap(({ comment, entries }) =>
    entries.flatMap((entry) => {
      if (entry.type !== "docs" || used.has(entry) || (!entry.docs && entry.copies.length === 0)) return [];
      const { file, line, column, endLine } = entry.range;
      const isReported = problems.some((problem) => problem.file === file && problem.line >= line && problem.line <= endLine && ["orphan-comment", "unhandled-declaration"].includes(problem.rule));
      return isReported ? [] : [violation(`This comment got lost: ${comment.text.slice(0, 40)}`, { file, line, column })];
    }));
}

/** The tokens of a signature are the source, apart from spaces and noise. */
function checkSignatures({ program: { decls, files }, sources }: Evidence): Problem[] {
  const starts = new Map<string, number>();
  const startOf = ({ range }: RawDecl): string => `${range.file}:${range.start}`;
  for (const decl of decls) if (decl.kind !== "namespace") starts.set(startOf(decl), (starts.get(startOf(decl)) ?? 0) + 1);
  const squash = (text: string): string => text.replace(/\\\r?\n|\s+/g, "");
  // What signatures leave out must be the use of a macro or pragma, and nothing else.
  const wrong = files.flatMap(({ path, text, noise }) => noise.flatMap(({ start, end }) => {
    const left = text.slice(start, end);
    if (/^[\p{L}_][\p{L}\p{N}_]*(?:\s*\([^]*\))?$/u.test(left)) return [];
    return [violation(`Signatures leave out something that is no macro: ${left}`, { file: path, ...(sources.get(path) as SourceText).position(start) })];
  }));
  return [...wrong, ...decls.flatMap((decl) => {
    const { uncommented, code } = sources.get(decl.range.file) as SourceText;
    const written = squash((decl.kind === "macro" ? uncommented : code).slice(decl.range.start, decl.range.end));
    // In `int a, *b;`, the signature of `b` leaves `a` out.
    const isAlone = decl.kind === "namespace" || starts.get(startOf(decl)) === 1;
    const signature = squash(textOf(decl.signature));
    if (isAlone ? written.startsWith(signature) : isSubsequence(decl.signature.map(({ text }) => squash(text)), written)) return [];
    return [violation(`The signature of ${decl.qualifiedName} is not what the header says: ${textOf(decl.signature)}`, decl.range)];
  })];
}

function isSubsequence(parts: readonly string[], text: string): boolean {
  let from = 0;
  for (const part of parts) {
    // One token may be put together from both sides of another declarator.
    for (const char of part) {
      const at = text.indexOf(char, from);
      if (at < 0) return false;
      from = at + 1;
    }
  }
  return true;
}
