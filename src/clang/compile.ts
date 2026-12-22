/** Turns the `compile` options into arguments for Clang. */
import { globSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { CompileOptions } from "../core/options.ts";

export const DEFAULT_STD = "c++23";

export class CompileSettingsError extends Error {
  override name = "CompileSettingsError";
}

/** Absolute paths of the files that match, sorted and without duplicates. */
export function findFiles(patterns: readonly string[], root: string): string[] {
  const found = patterns.flatMap((pattern) => globSync(pattern, { cwd: root }).map((path) => resolve(root, path)));
  return [...new Set(found)].sort();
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
    "-resource-dir",
    resourceDir,
  ];
}

/** Options with a path in them, which is relative to the folder that the compiler ran in. */
const PATH_OPTIONS = ["-I", "-isystem", "-iquote", "-idirafter", "-isysroot", "--sysroot", "-F"];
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
    for (let i = 0; i < args.length; i++) {
      const arg = args[i] as string;
      if (arg.startsWith("-std=")) {
        standards.add(arg.slice("-std=".length));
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
  return entries.map((entry: { directory?: unknown; arguments?: unknown; command?: unknown } | null) => {
    const directory = entry?.directory;
    const args = Array.isArray(entry?.arguments) ? entry.arguments.map(String) : entry?.command;
    if (typeof directory !== "string" || (typeof args !== "string" && !Array.isArray(args))) {
      throw new CompileSettingsError(`${path} has an entry without \`directory\` and \`command\` or \`arguments\``);
    }
    return { directory, args: typeof args === "string" ? splitCommand(args) : args };
  });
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
