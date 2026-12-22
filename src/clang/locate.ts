/** Finds libclang and the headers that belong to it. */
import { existsSync, globSync, realpathSync, statSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { loadLibclang } from "./ffi.ts";
import type { Libclang } from "./ffi.ts";

export const OLDEST_CLANG = 18;
export const LIBCLANG_VARIABLE = "VARDE_LIBCLANG";

export interface Clang {
  library: Libclang;
  /** Clang's own headers (`stddef.h` and so on), from the same installation. Pass it as `-resource-dir`. */
  resourceDir: string;
  /** How it was found. */
  source: "option" | "environment" | "search";
}

export interface LocateOptions {
  /** The `libclang` option, as an absolute path. */
  libclang?: string | undefined;
  env?: Readonly<Record<string, string | undefined>>;
  platform?: NodeJS.Platform;
  /** Search below this folder instead of `/`. For tests. */
  root?: string;
}

/** `part` says what is wrong: there is no usable library, or its headers are missing. */
export class ClangSetupError extends Error {
  override name = "ClangSetupError";
  readonly part: "library" | "headers";
  readonly fix: string;

  constructor(part: "library" | "headers", message: string, fix: string) {
    super(message);
    this.part = part;
    this.fix = fix;
  }
}

/**
 * Folders that may hold libclang, relative to the root. Apple's own Clang is left out: its versions are
 * numbered differently, so there is no telling whether one is new enough.
 */
const LIBRARY_DIRS: Partial<Record<NodeJS.Platform, string[]>> = {
  linux: [
    "usr/lib/llvm-*/lib", // Debian, Ubuntu and apt.llvm.org
    "usr/lib/*-linux-gnu",
    "usr/lib64/llvm*/lib", // Fedora's older versions
    "usr/lib64",
    "usr/lib",
    "usr/local/lib",
    "opt/llvm*/lib",
  ],
  darwin: [
    "opt/homebrew/opt/llvm*/lib", // Homebrew on Apple silicon
    "usr/local/opt/llvm*/lib", // Homebrew on Intel
    "opt/local/libexec/llvm-*/lib", // MacPorts
  ],
};

const LIBRARY_NAME = /^libclang(-\d+)?(\.so(\.\d+)*|\.dylib)$/;

/** Finds libclang, loads it, and finds its headers. Throws a `ClangSetupError` with a fix. */
export function openClang(options: LocateOptions = {}): Clang {
  const { env = process.env, platform = process.platform, root = "/" } = options;
  if (options.libclang) return openExact(options.libclang, "option", "the `libclang` option", platform, root);
  const variable = env[LIBCLANG_VARIABLE];
  if (variable) return openExact(resolve(variable), "environment", LIBCLANG_VARIABLE, platform, root);

  const libraries = findLibraries(platform, root);
  if (libraries.length > 0) return openFirst(libraries, "search", platform, root);
  const where = LIBRARY_DIRS[platform]?.map((dir) => join(root, dir)).join(", ");
  throw new ClangSetupError(
    "library",
    where ? `No libclang found in ${where}` : `Don't know where to look for libclang on ${platform}`,
    installFix(platform),
  );
}

/** All libraries in the usual places, newest first. The first path is kept when several lead to one file. */
export function findLibraries(platform: NodeJS.Platform, root = "/"): string[] {
  const dirs = (LIBRARY_DIRS[platform] ?? []).flatMap((pattern) => expand(pattern, root));
  return newestFirst(dirs.flatMap(librariesIn));
}

/** The folders that match a pattern with at most one `*`, sorted. */
function expand(pattern: string, root: string): string[] {
  // `globSync` lists links such as Homebrew's `opt/llvm`, but does not look inside them. So it only gets the part
  // up to the `*`.
  const [, wild = pattern, rest = ""] = /^(.*\*[^/]*)\/?(.*)$/.exec(pattern) ?? [];
  return globSync(wild, { cwd: root })
    .sort()
    .map((dir) => join(root, dir, rest));
}

/** Sorts by version, and keeps the first path when several lead to one file. */
function newestFirst(paths: string[]): string[] {
  const found = new Map<string, string>();
  for (const path of paths) {
    const real = realpathSync(path);
    if (!found.has(real)) found.set(real, path);
  }
  // A name such as `libclang.so` says nothing, but the file that it links to often does.
  const version = new Map([...found].map(([real, path]) => [path, versionFromPath(real) || versionFromPath(path)]));
  // The sort is stable, so libraries of unknown version keep the order of the folders and come last.
  return [...version].sort(([, a], [, b]) => b - a).map(([path]) => path);
}

/** The folder with Clang's own headers for this library and major version, or null. */
export function findResourceDir(library: string, major: number, root = "/"): string | null {
  const dirs = [...new Set([dirname(library), dirname(realpathSync(library))])];
  const candidates = [
    ...dirs.flatMap((dir) => [join(dir, "clang"), join(dir, "../lib/clang")]),
    // Debian keeps the library apart from the rest of LLVM.
    join(root, `usr/lib/llvm-${major}/lib/clang`),
    join(root, "usr/lib/clang"),
  ];
  for (const candidate of candidates) {
    // The folder is called `22`; packagers sometimes use the full version.
    for (const name of globSync(`{${major},${major}.*}`, { cwd: candidate })) {
      const dir = join(candidate, name);
      if (existsSync(join(dir, "include/stddef.h"))) return dir;
    }
  }
  return null;
}

function openExact(
  path: string,
  source: Clang["source"],
  setting: string,
  platform: NodeJS.Platform,
  root: string,
): Clang {
  const fix = `Correct ${setting}, or remove it to search for libclang automatically`;
  if (!existsSync(path)) throw new ClangSetupError("library", `${setting} is ${path}, which does not exist`, fix);
  if (!statSync(path).isDirectory()) return open(path, source, platform, root);
  const libraries = newestFirst([path, join(path, "lib"), join(path, "lib64")].flatMap(librariesIn));
  if (libraries.length > 0) return openFirst(libraries, source, platform, root);
  throw new ClangSetupError("library", `${setting} is ${path}, which has no libclang in it`, fix);
}

/** Opens the first library that works. `paths` must not be empty. */
function openFirst(paths: string[], source: Clang["source"], platform: NodeJS.Platform, root: string): Clang {
  const failures: ClangSetupError[] = [];
  for (const path of paths) {
    try {
      return open(path, source, platform, root);
    } catch (error) {
      failures.push(error as ClangSetupError);
    }
  }
  // A library that only lacks its headers is the closest to working.
  const best = failures.find((failure) => failure.part === "headers") ?? failures[0];
  throw best as ClangSetupError;
}

function open(path: string, source: Clang["source"], platform: NodeJS.Platform, root: string): Clang {
  let library: Libclang;
  try {
    library = loadLibclang(path);
  } catch (error) {
    throw new ClangSetupError("library", (error as Error).message, installFix(platform));
  }
  // Written this way round so that an unreadable version, NaN, is refused as well.
  if (!(library.major >= OLDEST_CLANG)) {
    throw new ClangSetupError(
      "library",
      `${path} is ${library.version}, but Clang ${OLDEST_CLANG} or newer is needed`,
      installFix(platform),
    );
  }
  const resourceDir = findResourceDir(path, library.major, root);
  if (resourceDir === null) {
    throw new ClangSetupError(
      "headers",
      `${path} works, but Clang ${library.major}'s own headers (stddef.h and others) are not installed with it`,
      platform === "darwin"
        ? installFix(platform)
        : `sudo apt install libclang-common-${library.major}-dev (on Fedora: sudo dnf install clang)`,
    );
  }
  return { library, resourceDir, source };
}

function librariesIn(dir: string): string[] {
  return globSync("libclang*", { cwd: dir })
    .filter((name) => LIBRARY_NAME.test(name))
    .sort()
    .map((name) => join(dir, name))
    // Without this, a link that leads nowhere would end the search.
    .filter((path) => existsSync(path));
}

/** A guess for sorting; the library itself says which version it is. */
function versionFromPath(path: string): number {
  const match =
    /libclang-(\d+)/.exec(basename(path)) ??
    /\.so\.(\d\d)/.exec(path) ??
    /llvm[-@]?(\d+)\/lib/.exec(path) ??
    // Homebrew's real folder, such as `Cellar/llvm/22.1.2/lib`.
    /llvm(?:@\d+)?\/(\d+)[^/]*\/lib/.exec(path);
  return Number(match?.[1] ?? 0);
}

function installFix(platform: NodeJS.Platform): string {
  return platform === "darwin"
    ? "brew install llvm"
    : "sudo apt install clang-22 libclang1-22 (on Fedora: sudo dnf install clang), " +
        `or set ${LIBCLANG_VARIABLE} to the library`;
}
