/**
 * What must be true of every model: SPEC.md section 11.4. A violation is a mistake in varde, not in the headers, so
 * these checks look only at the result and at the input, and use nothing of what happened in between.
 */
import type { Documentation, Model, Problem, SymbolRef } from "../model.ts";
import type { RawDecl, RawProgram, Token } from "../raw.ts";
import type { DocsEntry, ParsedComment } from "../comments/parse.ts";
import type { SourceText } from "./source.ts";
import { refIn } from "./documents.ts";
import { isTag, textOf } from "./entities.ts";
import { visitDocs } from "./tree.ts";

export interface Evidence {
  program: RawProgram;
  sources: ReadonlyMap<string, SourceText>;
  parsed: readonly ParsedComment[];
  /** The parts of comments that were taken into the documentation of something. */
  used: ReadonlySet<DocsEntry>;
  /** Where each part of a visible comment should be: in one of these, which are the finished ones of the model. */
  shown: readonly { entry: DocsEntry; isAboutParam: boolean; docs: readonly (Documentation | null)[] }[];
}

/** Not `in`: every plain object also has a `constructor` and a `toString`. */
const has = (record: object, key: string): boolean => Object.hasOwn(record, key);

export function checkInvariants(model: Model, evidence: Evidence): Problem[] {
  return [...checkSymbols(model, evidence.program), ...checkPages(model), ...checkLinks(model), ...checkComments(model, evidence), ...checkWords(model, evidence), ...checkSignatures(evidence)];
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
function checkLinks({ symbols, groups, namedSections, files, pages, mainPage, placements }: Model): Problem[] {
  const problems: Problem[] = [];
  const checkTokens = (name: string, lists: readonly (readonly Token[] | null)[]): void => {
    for (const token of lists.flatMap((tokens) => tokens ?? [])) {
      if (token.kind === "symbol" && !has(placements, token.target)) problems.push(violation(`${name} links ${token.text} to something hidden`));
    }
  };
  const checkRef = (name: string, { query, status, target, place }: SymbolRef): void => {
    const isResolved = status === "resolved";
    const isRight = isResolved ? place !== undefined && (has(pages, place.page) || (mainPage !== undefined && place.page === "")) && (target === null || has(placements, target)) : place === undefined && target === null;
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
    for (const { signature, targets, docs, section } of symbol.usings ?? []) {
      checkTokens(name, [signature]);
      checkDocs(name, docs);
      if (!targets.every((id) => has(placements, id))) problems.push(violation(`${name} names a hidden member with using`));
      if (section !== null && !has(namedSections, section)) problems.push(violation(`${name} has a using declaration in the block ${section}, which does not exist`));
    }
  }
  for (const { id, parent } of Object.values(namedSections)) {
    if (parent !== null && !has(symbols, parent)) problems.push(violation(`The block ${id} is in something hidden`));
  }
  for (const { id, docs } of [...Object.values(groups), ...Object.values(namedSections)]) checkDocs(id, docs);
  for (const { path, docs } of Object.values(files)) checkDocs(path, docs);
  for (const { kind, title, docs } of Object.values(pages)) if (kind === "text") checkDocs(title, docs);
  checkDocs("the main page", mainPage?.docs ?? null);
  return problems;
}

/** Finds the problems with one of these rules that a comment has. */
function problemsAt({ problems }: Model, rules: readonly string[]): (range: { file: string; line: number; endLine: number }) => boolean {
  const lines = new Map<string | null, number[]>();
  for (const { rule, file, line } of problems) if (rules.includes(rule)) lines.set(file, [...(lines.get(file) ?? []), line]);
  return ({ file, line, endLine }) => lines.get(file)?.some((one) => one >= line && one <= endLine) ?? false;
}

/** Each documentation comment is about something, or reported. */
function checkComments(model: Model, { parsed, used }: Evidence): Problem[] {
  const isReported = problemsAt(model, ["orphan-comment"]);
  return parsed.flatMap(({ comment, entries }) =>
    entries.flatMap((entry) => {
      if (entry.type !== "docs" || used.has(entry) || (!entry.docs && entry.copies.length === 0)) return [];
      const { file, line, column } = entry.range;
      return isReported(entry.range) ? [] : [violation(`This comment got lost: ${comment.text.slice(0, 40)}`, { file, line, column })];
    }));
}

/** Every word of a visible comment, as it was read, is in the finished documentation. */
function checkWords(model: Model, { shown }: Evidence): Problem[] {
  const isMismatch = problemsAt(model, ["param-mismatch"]);
  return shown.flatMap(({ entry: { docs, range }, isAboutParam, docs: finished }) => {
    if (!docs) return [];
    // Of two descriptions of one parameter, the second is not shown, and reported.
    const isTwice = isMismatch(range);
    if (isTwice && isAboutParam) return [];
    const kept = new Set(finished.flatMap((one) => wordsOf(one, false)));
    const lost = wordsOf(isTwice ? { ...docs, params: [], tparams: [] } : docs, true).filter((word) => !kept.has(word));
    return lost.length === 0 ? [] : [violation(`The documentation lacks words of this comment: ${[...new Set(lost)].slice(0, 5).join(", ")}`, range)];
  });
}

/** Not text, or, like the names of parameters, written as the shown declaration has them. */
const NO_TEXT: ReadonlySet<string> = new Set(["type", "ref", "url", "id", "lang", "kind", "range", "names", "direction", "factors"]);

/**
 * The words in all texts of a piece of documentation.
 * @param isRead Whether it is as it was read. Then `@ref` can still have the id of a group, which its title replaces.
 */
function wordsOf(value: unknown, isRead: boolean): string[] {
  if (typeof value === "string") return value.match(/[\p{L}\p{N}]+/gu) ?? [];
  if (Array.isArray(value)) return value.flatMap((one) => wordsOf(one, isRead));
  if (typeof value !== "object" || value === null) return [];
  const { type, ref, url, children } = value as { type?: unknown; ref?: SymbolRef; url?: string; children?: { text?: string }[] };
  // The title of an anchor is that of its heading, which has the same words.
  if (type === "anchor") return [];
  const query = type === "symbol" ? ref?.query : type === "link" ? refIn(url as string) : undefined;
  if (isRead && query !== undefined) return children?.length === 1 && children[0]?.text === query ? [] : wordsOf(children, isRead);
  return Object.entries(value).flatMap(([key, inner]) => (NO_TEXT.has(key) ? [] : wordsOf(inner, isRead)));
}

/**
 * The tokens of a signature are the source, apart from spaces and noise, and nothing of the declaration is missing: what
 * follows is its body, its value, or the next declaration.
 */
function checkSignatures({ program: { decls, files }, sources }: Evidence): Problem[] {
  const starts = new Map<string, number>();
  const startOf = ({ range }: RawDecl): string => `${range.file}:${range.start}`;
  for (const decl of decls) if (decl.kind !== "namespace") starts.set(startOf(decl), (starts.get(startOf(decl)) ?? 0) + 1);
  const squash = (text: string): string => text.replace(/\\\r?\n|\s+/g, "");
  // What signatures leave out must be the use of a macro or pragma, and nothing else.
  const wrong = files.flatMap(({ path, noise }) => noise.flatMap(({ start, end }) => {
    const left = (sources.get(path) as SourceText).uncommented.slice(start, end).replace(/\\\r?\n/g, " ");
    if (/^[\p{L}_$][\p{L}\p{N}_$]*(?:\s*\([^]*\))?$/u.test(left)) return [];
    return [violation(`Signatures leave out something that is no macro: ${left}`, { file: path, ...(sources.get(path) as SourceText).position(start) })];
  }));
  return [...wrong, ...decls.flatMap((decl) => {
    const { uncommented, code } = sources.get(decl.range.file) as SourceText;
    const { range, nameRange, kind } = decl;
    const source = kind === "macro" ? uncommented : code;
    const written = squash(source.slice(range.start, range.end));
    const signature = squash(textOf(decl.signature));
    // In `int a, *b;`, the signature of `b` leaves `a` out.
    const isAlone = kind === "namespace" || starts.get(startOf(decl)) === 1;
    const [start = null] = MACRO.exec(source.slice(range.start, range.end)) ?? [];
    const isRight = kind === "macro" ? start !== null && signature === squash(start)
      : isAlone ? isWhole(signature, written, kind) || (isMacroUse(textOf(decl.signature), kind) && written.startsWith(signature))
      : splits(signature, squash(source.slice(nameRange.start, nameRange.end))).some(([before, after]) =>
        isSubsequence(before, squash(source.slice(range.start, nameRange.start))) && isWhole(after, squash(source.slice(nameRange.start, range.end)), kind));
    if (isRight) return [];
    return [violation(`The signature of ${decl.qualifiedName} is not what the header says: ${textOf(decl.signature)}`, decl.range)];
  })];
}

/** Whether a signature is the start of what is written, and goes on up to where a declaration can end. */
const isWhole = (signature: string, written: string, kind: RawDecl["kind"]): boolean =>
  signature !== "" && written.startsWith(signature) && /^(?:[{;=:,]|try\b|$)/.test(written.slice(signature.length)) &&
  // The bases of a class and the type of an enum are a part of it.
  !(isTag(kind) && written.charAt(signature.length) === ":");

/** The start of a `#define`, without what the macro stands for. */
const MACRO = /^\s*#(?:\s|\\\r?\n)*define(?:\s|\\\r?\n)+[\p{L}_$][\p{L}\p{N}_$]*(?:\([^)]*\))?/u;

/** For what a macro declares, as in `OPEN_CLASS(A)`, the signature is that. What follows can be anything. */
const isMacroUse = (signature: string, kind: RawDecl["kind"]): boolean =>
  kind !== "constructor" && /^\s*(?!(?:class|struct|union|enum|namespace|template|concept|using|typedef|auto|void|bool|char|int|long|short|float|double|unsigned|signed|const|static|inline|extern)\b)[\p{L}_][\p{L}\p{N}_]*\s*(?:\([^]*\))?\s*$/u.test(signature);

/** The two sides of each place where a text has this word. */
const splits = (text: string, word: string): [string, string][] =>
  Array.from({ length: text.length }, (_, at) => at).filter((at) => text.startsWith(word, at)).map((at) => [text.slice(0, at), text.slice(at)]);

/** One token may be put together from both sides of another declarator, so this compares characters. */
function isSubsequence(part: string, text: string): boolean {
  let from = 0;
  for (const char of part) {
    from = text.indexOf(char, from) + 1;
    if (from === 0) return false;
  }
  return true;
}
