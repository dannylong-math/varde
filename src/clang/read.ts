/** Stage 1 of the pipeline: reads C++ headers into plain data. */
import { readFileSync, realpathSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import type { ResolvedOptions } from "../core/options.ts";
import type { RawDecl, RawDiagnostic, RawFile, RawProgram, RawUsing } from "../core/raw.ts";
import { compileArguments, findDeadLinks, findFiles, patternPlaces } from "./compile.ts";
import type { Diagnostic } from "./ffi.ts";
import type { Span } from "./lexer.ts";
import { openClang } from "./locate.ts";
import type { Clang } from "./locate.ts";
import { HeaderFacts } from "./references.ts";
import { Source } from "./source.ts";
import { LAST, readUnit } from "./unit.ts";
import type { Inclusion, UnitResult } from "./unit.ts";

/** The options that matter for reading. */
export type ReadOptions = Pick<ResolvedOptions, "headers" | "docs" | "compile"> & Partial<Pick<ResolvedOptions, "exclude" | "libclang">>;

interface Header {
  /** Absolute. */
  path: string;
  source: Source;
}

interface Reading extends Omit<UnitResult, "repeated"> {
  diagnostics: RawDiagnostic[];
}

interface Together extends Reading, Pick<UnitResult, "repeated"> {
  /** The `diagnostics` that only say that something is declared twice at one place, so in a header that was read twice. */
  clashes: RawDiagnostic[];
}

/**
 * Reads all configured headers and comment files. Problems in the C++ don't throw but are in `diagnostics`.
 *
 * Throws a `ClangSetupError` when libclang can't be used, and a `CompileSettingsError` or `LibclangError` when the
 * `compile` options can't.
 *
 * @param root Folder that relative paths in the options start from.
 * @param clang The libclang to use, when it is already open.
 */
export function readProgram(
  options: ReadOptions,
  root: string,
  clang: Clang = openClang({ libclang: options.libclang && resolve(root, options.libclang) }),
): RawProgram {
  const problems: RawDiagnostic[] = [];
  const { exclude = [] } = options;
  const load = (path: string): Header => {
    const bytes = readFileSync(path);
    const text = bytes.toString("utf8");
    const source = new Source(relative(root, path).replaceAll(sep, "/"), text);
    if (!bytes.equals(Buffer.from(text))) problems.push(problem("warning", "The file is not valid UTF-8", source.path, "Save it as UTF-8"));
    return { path, source };
  };
  for (const name of ["headers", "docs"] as const) {
    for (const pattern of options[name]) {
      if (findFiles([pattern], root).length > 0) continue;
      problems.push(problem("error", `No files match ${pattern}`, null, `Correct \`${name}\`: patterns are relative to ${root}`));
    }
  }
  const all = exclude.length > 0 ? findFiles([...options.headers, ...options.docs], root) : [];
  for (const pattern of exclude) {
    if (all.some(patternPlaces([pattern], root).matches)) continue;
    problems.push(problem("warning", `No file of \`headers\` or \`docs\` matches ${pattern}`, null, `Correct \`exclude\`: patterns are relative to ${root}`));
  }
  const { matches: isExcluded } = patternPlaces(exclude, root);
  for (const path of findDeadLinks([...options.headers, ...options.docs], root).filter((link) => !isExcluded(link))) {
    problems.push(problem("warning", "This link leads to a file that does not exist", relative(root, path).replaceAll(sep, "/"), "Repair or remove the link"));
  }
  const headerPaths = findFiles(options.headers, root, exclude);
  const headers = headerPaths.map(load);
  const docs = findFiles(options.docs, root, exclude).filter((path) => !headerPaths.includes(path)).map(load);

  const args = compileArguments(options.compile, root, clang.resourceDir);
  const { decls, usings, unhandled, skipped, noise, diagnostics, includes } = readHeaders(headers, args, root, clang);
  const order = new Map(headers.map(({ source }, i) => [source.path, i]));
  const files: RawFile[] = [
    ...headers.map(({ path, source }) => ({
      path: source.path,
      text: source.text,
      include: includeName(path, args),
      skipped: skippedLines(source, skipped.get(source.path) as Span[]),
      noise: noise.get(source.path) as Span[],
    })),
    ...docs.map(({ source }) => ({ path: source.path, text: source.text, include: null, skipped: [], noise: [] })),
  ];
  return {
    files,
    decls: decls.sort(
      (a, b) =>
        (order.get(a.range.file) as number) - (order.get(b.range.file) as number) ||
        a.range.start - b.range.start ||
        a.nameRange.start - b.nameRange.start,
    ),
    diagnostics: [...problems, ...diagnostics],
    unhandled,
    usings: usings.sort((a, b) => (order.get(a.range.file) as number) - (order.get(b.range.file) as number) || a.range.start - b.range.start),
    includes: [...new Set(includes.flatMap((inclusion) => includedPlaces(inclusion, args)))].sort(),
  };
}

function readHeaders(headers: readonly Header[], args: readonly string[], root: string, clang: Clang): Reading {
  const together = readTogether(headers, headers, args, root, clang);
  if (!hasErrorsOfRepeating(together)) return together;
  // A header without an include guard was read twice, which causes errors in it that say nothing about the code.
  // Usually it is enough to leave it to the header that includes it.
  const others = headers.filter(({ source }) => !together.repeated.has(source.path));
  const once = others.length === 0 ? together : readTogether(others, headers, args, root, clang);
  // Nothing may include it: code with mistakes can also say something twice.
  if (!hasErrorsOfRepeating(once) && headers.every(({ source }) => once.skipped.has(source.path)) && saysTheSame(once, together)) return once;
  // Else read each header by itself. That takes long, and does not help against errors elsewhere.
  const apart = headers.map((header) => ({ header, ...readTogether([header], headers, args, root, clang) }));
  const own = <T>(list: (result: Reading) => T[], file: (item: T) => string): T[] =>
    apart.flatMap((result) => list(result).filter((item) => file(item) === result.header.source.path));
  const reading: Reading = {
    decls: own((result) => result.decls, (decl) => decl.range.file),
    usings: own((result) => result.usings, (using) => using.range.file),
    unhandled: own((result) => result.unhandled, (kind) => kind.file),
    skipped: new Map(apart.flatMap(({ header, skipped }) => [...skipped].filter(([path]) => path === header.source.path))),
    noise: new Map(apart.flatMap(({ header, noise }) => [...noise].filter(([path]) => path === header.source.path))),
    diagnostics: unique(apart.flatMap(({ diagnostics }) => diagnostics)),
    includes: apart.flatMap(({ includes }) => includes),
  };
  return countErrors(reading) < countErrors(together) ? reading : together;
}

/** Whether there are errors in a header that was read more than once. */
const hasErrorsOfRepeating = ({ diagnostics, repeated }: Pick<Together, "diagnostics" | "repeated">): boolean =>
  diagnostics.some(({ severity, file }) => severity !== "warning" && file !== null && repeated.has(file));

/**
 * Whether nothing but the errors of repeating is gone without the headers that others include, and nothing is wrong that
 * was not before. The others may include such a header in a namespace, define macros that change it, or declare what it
 * needs, and headers after it may need it without saying so.
 */
function saysTheSame(once: Together, together: Together): boolean {
  const errors = (diagnostics: readonly RawDiagnostic[]): string[] =>
    diagnostics.filter(({ severity }) => severity !== "warning").map((error) => JSON.stringify(error));
  const before = new Set(errors(together.diagnostics));
  const after = new Set(errors(once.diagnostics));
  const clashes = new Set(errors(together.clashes));
  const inRepeated = together.diagnostics.filter(({ file }) => file !== null && together.repeated.has(file));
  const declared = new Set(once.decls.flatMap((decl) => [placeOf(decl), `${placeOf(decl)} ${decl.id}`]));
  return (
    [...after].every((error) => before.has(error)) &&
    errors(inRepeated).every((error) => after.has(error) || clashes.has(error)) &&
    keysOf(together.decls).every((key) => declared.has(key)) &&
    together.usings.every((using) => once.usings.some((other) => isSameUsing(using, other)))
  );
}

const placeOf = ({ kind, nameRange }: RawDecl): string => `${nameRange.file}:${nameRange.start} ${kind}`;

const isSameUsing = (one: RawUsing, other: RawUsing): boolean =>
  one.range.file === other.range.file && one.range.start === other.range.start && one.name === other.name;

/** The place of each declaration, with its id if that is the same however often the header is read. */
function keysOf(decls: readonly RawDecl[]): string[] {
  const byId = new Map(decls.map((decl) => [decl.id, decl]));
  // Clang takes the name away from a class that it can't have twice, and with it the ids of what is inside.
  const isNameless = (decl: RawDecl): boolean => {
    const parent = decl.parent === null ? undefined : byId.get(decl.parent);
    return decl.isAnonymous || (parent !== undefined && isNameless(parent));
  };
  // The ids of macros count how often they are defined.
  return decls.map((decl) => (decl.kind === "macro" || isNameless(decl) ? placeOf(decl) : `${placeOf(decl)} ${decl.id}`));
}

/** Reads one translation unit that includes `included`. */
function readTogether(
  included: readonly Header[],
  headers: readonly Header[],
  args: readonly string[],
  root: string,
  clang: Clang,
  hasBodies = false,
): Together {
  const { library } = clang;
  const main = join(root, "varde-main.cpp");
  const unsaved: Record<string, string> = {
    [main]: included.map(({ path }) => `#include ${JSON.stringify(path)}\n`).join("") + (hasBodies ? "" : `extern int ${LAST};\n`),
    // The same text that the offsets are converted with, even if the file changes in the meantime.
    ...Object.fromEntries(headers.map(({ path, source }) => [path, source.text])),
  };
  const byRealPath = new Map(headers.map(({ path, source }) => [realpathSync.native(path), new HeaderFacts(source, path)]));
  const known = new Map<string, HeaderFacts | null>([[main, null]]);
  /** Clang writes the path as it was included, such as `a/../b.hpp`. */
  const header = (clangPath: string): HeaderFacts | null => {
    let found = known.get(clangPath);
    if (found === undefined) {
      // The native version, because the other one goes up from a link's name instead of from where it leads.
      found = byRealPath.get(realpathSync.native(clangPath)) ?? null;
      known.set(clangPath, found);
    }
    return found;
  };
  const together = library.parse({ file: main, args, unsaved, skipFunctionBodies: !hasBodies }, (unit) => {
    // What only a body uses seems to be unused without it.
    const found = unit.diagnostics().filter(isProblem).filter(({ option }) => hasBodies || !/^-W(unused|unneeded)/.test(option));
    const convert = (diagnostics: readonly Problem[]): RawDiagnostic[] =>
      unique(diagnostics.map((diagnostic) => convertDiagnostic(diagnostic, header, main)));
    const result = readUnit(unit, { library, args, main, unsaved, header, hasBodies, included: included.map(({ path }) => header(path) as HeaderFacts) });
    return result && {
      ...result,
      diagnostics: convert(found),
      clashes: convert(found.filter(({ location, notes }) =>
        notes.some((note) => note.location.file === location.file && note.location.offset === location.offset))),
    };
  });
  // Reading without the bodies of functions takes less time, but it is not always enough.
  return together ?? readTogether(included, headers, args, root, clang, true);
}

type Problem = Diagnostic & Pick<RawDiagnostic, "severity">;

const isProblem = (diagnostic: Diagnostic): diagnostic is Problem => !["ignored", "note"].includes(diagnostic.severity);

function convertDiagnostic(
  { severity, message, location }: Problem,
  header: (path: string) => HeaderFacts | null,
  main: string,
): RawDiagnostic {
  if (location.file === null || location.file === main) return problem(severity, message, null);
  const facts = header(location.file);
  if (!facts) return { severity, message, file: location.file, line: location.line, column: location.column };
  const index = facts.source.index(location.offset);
  const { file, line, column } = facts.source.range(index, index);
  return { severity, message, file, line, column };
}

const problem = (severity: RawDiagnostic["severity"], message: string, file: string | null, suggestion?: string): RawDiagnostic => ({
  severity, message, file, line: 0, column: 0, ...(suggestion === undefined ? {} : { suggestion }),
});

const countErrors = ({ diagnostics }: Reading): number => diagnostics.filter(({ severity }) => severity !== "warning").length;

const unique = <T>(items: readonly T[]): T[] => [...new Map(items.map((item) => [JSON.stringify(item), item])).values()];

/** The lines between directives. Clang's range goes from one directive to the end of the next. */
function skippedLines(source: Source, spans: readonly Span[]): RawFile["skipped"] {
  return spans
    .map(({ start, end }) => ({ startLine: source.line(start) + 1, endLine: source.line(end) - 1 }))
    .filter(({ startLine, endLine }) => startLine <= endLine);
}

/** The folders in which Clang looks for includes, apart from its own. */
const includeFolders = (args: readonly string[]): string[] =>
  args.flatMap((arg, i) => {
    const option = ["-I", "-isystem", "-iquote", "-idirafter"].find((name) => arg.startsWith(name));
    return option ? [arg.slice(option.length) || (args[i + 1] as string)] : [];
  });

/** Where an included file is, or where it could be when it is missing. */
const includedPlaces = ({ from, name, path }: Inclusion, args: readonly string[]): string[] =>
  path === null ? [from === null ? "." : dirname(from), ...includeFolders(args)].map((folder) => resolve(folder, name)) : [resolve(path)];

/** The path below the innermost include folder that the header is in; null when it is in none. */
function includeName(path: string, args: readonly string[]): string | null {
  const names = includeFolders(args).flatMap((folder) => {
    const name = relative(folder, path);
    return name.startsWith("..") ? [] : [name.replaceAll(sep, "/")];
  });
  return names.sort((a, b) => a.length - b.length)[0] ?? null;
}
