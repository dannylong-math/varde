/** Finds example files, for `@snippet` in comments and `<CppSnippet>` in guides. */
import { statSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import type { ResolvedOptions } from "../core/options.ts";

/**
 * Where a file can be, in the order in which to look: the project's own folder, and then those of `examples`. Nothing
 * outside of these is ever shown.
 */
export const examplePaths = ({ examples }: Pick<ResolvedOptions, "examples">, root: string, file: string): string[] =>
  [".", ...examples].flatMap((folder) => [".", ...examples].some((allowed) => isInside(resolve(root, allowed), resolve(root, folder, file))) ? [resolve(root, folder, file)] : []);

/** A file that exists, but not in the folders that examples may come from. */
export interface OutsideExample {
  /** The one to add to `examples`, from the project's folder. */
  outside: string;
}

/** For a file that isn't at any of `examplePaths`: whether only the option is missing. */
export function outsideExample({ examples }: Pick<ResolvedOptions, "examples">, root: string, file: string): OutsideExample | null {
  const path = firstFile([".", ...examples].map((folder) => resolve(root, folder, file)));
  return path === null ? null : { outside: relative(root, dirname(path)).replaceAll(sep, "/") };
}

const isInside = (folder: string, path: string): boolean => {
  const way = relative(folder, path);
  return way !== ".." && !way.startsWith(`..${sep}`) && !isAbsolute(way);
};

/** The first of these that is a file. */
export const firstFile = (paths: readonly string[]): string | null =>
  paths.find((path) => statSync(path, { throwIfNoEntry: false })?.isFile()) ?? null;
