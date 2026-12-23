/** Turns the `compile` options into arguments for Clang. */
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { basename, extname, join, matchesGlob, relative, resolve } from "node:path";
import type { CompileOptions } from "../core/options.ts";

export const DEFAULT_STD = "c++23";

export class CompileSettingsError extends Error {
  override name = "CompileSettingsError";
}

/**
 * Absolute paths of the files that match the glob patterns, sorted, and each file once. Links to folders are
 * followed, which Node's own `globSync` does not do. Hidden folders and `node_modules` are left out, unless a
 * pattern starts with them, and so is what matches one of `exclude`.
 */
export function findFiles(patterns: readonly string[], root: string, exclude: readonly string[] = []): string[] {
  const found = new Map<string, FoundFile>();
  const excluded = patternPlaces(exclude, root);
  for (const file of patterns.flatMap((pattern) => matches(pattern, root))) {
    if (file.dead || excluded.matches(file.path)) continue;
    const known = found.get(file.real);
    // The path without links is the one that other headers use.
    if (!known || (known.linked && !file.linked)) found.set(file.real, file);
  }
  return [...found.values()].map((file) => file.path).sort();
}

/** Absolute paths of links that match the patterns and lead nowhere. */
export const findDeadLinks = (patterns: readonly string[], root: string): string[] =>
  [...new Set(patterns.flatMap((pattern) => matches(pattern, root)).filter(({ dead }) => dead).map(({ path }) => path))].sort();

interface FoundFile {
  path: string;
  real: string;
  /** Whether a link to a folder was followed to get there. */
  linked: boolean;
  /** Whether it is a link that leads nowhere. */
  dead: boolean;
}

/**
 * What decides which files belong to the patterns, for noticing changes: a path that `matches` may be one of
 * `findFiles`, now or when it exists. All are below one of `places`, which are folders and files.
 */
export function patternPlaces(patterns: readonly string[], root: string, exclude: readonly string[] = []): { places: string[]; matches: (path: string) => boolean } {
  const [all, others] = [patterns, exclude].map((list) => list.map((pattern) => splitPattern(pattern, root))) as [Pattern[], Pattern[]];
  const isIn = (path: string, list: readonly Pattern[]): boolean =>
    list.some(({ base, rest }) => (rest === null ? path === base : path.startsWith(join(base, "/")) && matchesGlob(relative(base, path), rest)));
  // A pattern that excludes a folder need not exclude what is in it.
  const places = all.filter(({ base, rest }) => rest !== null || !isIn(base, others)).map(({ base }) => base);
  return { places: [...new Set(places)], matches: (path) => isIn(path, all) && !isIn(path, others) };
}

/** The part of a pattern before the first wildcard, and what comes after it; null when there is none. */
interface Pattern {
  base: string;
  rest: string | null;
}

function splitPattern(pattern: string, root: string): Pattern {
  const parts = pattern.split("/");
  const magic = parts.findIndex((part) => /[*?[{]|[@+!]\(/.test(part));
  if (magic < 0) return { base: resolve(root, pattern), rest: null };
  // With a slash after each part, `/**` gives `/` and `**` gives nothing, which means the root.
  return { base: resolve(root, parts.slice(0, magic).map((part) => `${part}/`).join("")), rest: parts.slice(magic).join("/") };
}

function matches(pattern: string, root: string): FoundFile[] {
  const { base, rest } = splitPattern(pattern, root);
  if (rest === null) return kindOf(base) === "file" ? [{ path: base, real: realpathSync(base), linked: false, dead: false }] : [];
  if (kindOf(base) !== "folder") return [];
  return walk(base, "", [realpathSync(base)], false).filter(({ name }) => matchesGlob(name, rest));
}

/** All files below `base/name`. `above` holds the real paths of the folders on the way, to notice circles. */
function walk(base: string, name: string, above: string[], linked: boolean): (FoundFile & { name: string })[] {
  return readdirSync(join(base, name), { withFileTypes: true }).flatMap((entry) => {
    const child = join(name, entry.name);
    const path = join(base, child);
    const kind = kindOf(path);
    // Editors make hidden links that lead nowhere, to lock a file.
    if (kind === null) return entry.isSymbolicLink() && !entry.name.startsWith(".") && isDead(path) ? [{ name: child, path, real: path, linked, dead: true }] : [];
    const real = realpathSync(path);
    if (kind === "file") return [{ name: child, path, real, linked, dead: false }];
    if (entry.name.startsWith(".") || entry.name === "node_modules" || above.includes(real)) return [];
    return walk(base, child, [...above, real], linked || entry.isSymbolicLink());
  });
}

/** Whether nothing is there, and not a socket or something that can't be read. */
const isDead = (link: string): boolean => !existsSync(link);

/** Follows links. Null for a link that leads nowhere, and for things such as sockets. */
function kindOf(path: string): "file" | "folder" | null {
  try {
    const stats = statSync(path);
    return stats.isFile() ? "file" : stats.isDirectory() ? "folder" : null;
  } catch {
    return null;
  }
}

/**
 * All arguments that Clang needs to read a header as C++. Relative paths are relative to `root`.
 * Throws a `CompileSettingsError` when `compileCommands` can't be used.
 */
export function compileArguments(options: CompileOptions, root: string, resourceDir: string): string[] {
  const fromDatabase = options.compileCommands
    ? databaseArguments(resolve(root, options.compileCommands), options.std)
    : [`-std=${options.std ?? DEFAULT_STD}`];
  return [
    "-xc++",
    ...fromDatabase,
    ...options.includes.map((path) => `-I${resolve(root, path)}`),
    ...options.defines.map((define) => `-D${define}`),
    ...resolvePaths(options.arguments, root),
    "-resource-dir",
    resourceDir,
  ];
}

/** Options with a path in them, which is relative to the folder that the compiler ran in. */
const PATH_OPTIONS = ["-I", "-isystem", "-iquote", "-idirafter", "-isysroot", "--sysroot", "-F"];
/** Clang looks for these files in the include folders too. */
const FILE_OPTIONS = ["-include", "-imacros"];

/** The same arguments, with relative paths resolved: Clang would start in the folder where varde runs. */
function resolvePaths(args: readonly string[], root: string): string[] {
  const absolute = (option: string, value: string): string => {
    const path = resolve(root, value);
    return FILE_OPTIONS.includes(option) && !existsSync(path) ? value : path;
  };
  const options = [...FILE_OPTIONS, ...PATH_OPTIONS];
  return args.map((arg, i) => {
    const before = args[i - 1] ?? "";
    // `-Xclang -I -Xclang a` is one option in four arguments.
    if (options.includes(before)) return arg.startsWith("-") ? arg : absolute(before, arg);
    const option = options.find((name) => arg.startsWith(name) && arg !== name);
    if (option === undefined) return arg;
    const value = arg.slice(option.length);
    if (!value.startsWith("=")) return option + absolute(option, value);
    // `-I=a` means a folder in the one of `--sysroot`.
    return option.startsWith("--") ? `${option}=${absolute(option, value.slice(1))}` : arg;
  });
}
const PLAIN_OPTIONS = ["-D", "-U"];

/**
 * Headers have no entry of their own in `compile_commands.json`, so this takes together what all entries say
 * about includes and defines, in order of appearance. `-include` is left out: CMake uses it for precompiled
 * headers, which only work with the compiler that made them.
 */
function databaseArguments(path: string, std: string | undefined): string[] {
  const entries = readDatabase(path);
  const standards = new Set<string>();
  const collected = new Map<string, string[]>();
  for (const { directory, args } of entries) {
    const standard = lastStandard(args);
    if (standard) standards.add(standard);
    for (let i = 0; i < args.length; i++) {
      const arg = args[i] as string;
      if (arg.startsWith("-stdlib=")) {
        collected.set("-stdlib", [arg]);
        continue;
      }
      const option = [...PATH_OPTIONS, ...PLAIN_OPTIONS].find((name) => arg.startsWith(name));
      if (!option) continue;
      // The value is either attached or the next argument.
      const attached = arg.slice(option.length).replace(/^=/, "");
      const value = attached || args[++i];
      if (value === undefined) continue;
      const full = PATH_OPTIONS.includes(option) ? resolve(directory, value) : value;
      collected.set(`${option} ${full}`, [option, full]);
    }
  }
  if (std === undefined && standards.size > 1) {
    throw new CompileSettingsError(
      `${path} uses several C++ standards (${[...standards].join(", ")}). Choose one with \`compile.std\``,
    );
  }
  const [only] = standards;
  return [`-std=${std ?? only ?? DEFAULT_STD}`, ...[...collected.values()].flat()];
}

/** The standard that a command uses: the last one counts. */
function lastStandard(args: readonly string[]): string | undefined {
  return args
    .map((arg, i) => /^--?std=(.*)$/.exec(arg)?.[1] ?? (args[i - 1] === "--std" ? arg : undefined))
    .findLast((standard) => standard !== undefined);
}

/** Whether a command compiles C++. `file` is what it compiles. */
function isCpp(args: readonly string[], file: string): boolean {
  const language = args
    .map((arg, i) => /^-x(.+)$/.exec(arg)?.[1] ?? (args[i - 1] === "-x" ? arg : undefined))
    .findLast((value) => value !== undefined);
  if (language) return language.includes("c++");
  const standard = lastStandard(args);
  if (standard) return standard.includes("++");
  // `g++` and `clang++` read a file called `.c` as C++, but not assembly.
  const compiler = basename(args[0] ?? "");
  return extname(file) === ".c" ? compiler.includes("++") : !/^\.(s|S|sx|asm|m)$/.test(extname(file));
}

/** The commands that compile C++. */
function readDatabase(path: string): { directory: string; args: string[] }[] {
  let entries: unknown;
  try {
    entries = JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    throw new CompileSettingsError(`Cannot read ${path}: ${(error as Error).message}`);
  }
  if (!Array.isArray(entries) || entries.length === 0) {
    throw new CompileSettingsError(`${path} has no compile commands in it`);
  }
  const commands = entries.map((entry: { directory?: unknown; arguments?: unknown; command?: unknown; file?: unknown } | null) => {
    const directory = entry?.directory;
    const args = Array.isArray(entry?.arguments) ? entry.arguments.map(String) : entry?.command;
    if (typeof directory !== "string" || (typeof args !== "string" && !Array.isArray(args))) {
      throw new CompileSettingsError(`${path} has an entry without \`directory\` and \`command\` or \`arguments\``);
    }
    const file = typeof entry?.file === "string" ? entry.file : "";
    return { directory, file, args: typeof args === "string" ? splitCommand(args) : args };
  });
  const cpp = commands.filter(({ args, file }) => isCpp(args, file));
  if (cpp.length === 0) throw new CompileSettingsError(`${path} has no C++ commands in it`);
  return cpp;
}

/** Splits a command as a POSIX shell would, without expanding anything. */
function splitCommand(command: string): string[] {
  const words = command.match(/(?:[^\s"'\\]|\\[^]|'[^']*'|"(?:[^"\\]|\\[^])*")+/g) ?? [];
  return words.map((word) =>
    word.replace(/\\([^])|'([^']*)'|"((?:[^"\\]|\\[^])*)"/g, (_, escaped?: string, single?: string, double?: string) =>
      // Between double quotes, a backslash is only special before these.
      escaped ?? single ?? (double as string).replace(/\\(["\\$`])/g, "$1"),
    ),
  );
}
