/** Finds example files, for `@snippet` in comments and `<CppSnippet>` in guides. */
import { realpathSync, statSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import type { ResolvedOptions } from "../core/options.ts";

/**
 * Where a file can be, in the order in which to look: the project's own folder, and then those of `examples`. Nothing
 * outside of these is ever shown, also not through a link, and nothing hidden, such as `.env`.
 */
export function examplePaths({ examples }: Pick<ResolvedOptions, "examples">, root: string, file: string): string[] {
  const folders = [".", ...examples].map((folder) => resolve(root, folder));
  const isAllowed = (path: string): boolean => {
    const real = realPath(path);
    return folders.some((folder) => isVisibleIn(folder, path)) && (real === null || folders.some((folder) => isVisibleIn(realPath(folder) ?? folder, real)));
  };
  return folders.map((folder) => resolve(folder, file)).filter(isAllowed);
}

/** A file that exists, but not in the folders that examples may come from. */
export interface OutsideExample {
  /** The one to add to `examples`, from the project's folder. */
  outside: string;
}

/** For a file that isn't at any of `examplePaths`: whether only the option is missing. Not for hidden files. */
export function outsideExample({ examples }: Pick<ResolvedOptions, "examples">, root: string, file: string): OutsideExample | null {
  const path = firstFile([".", ...examples].map((folder) => resolve(root, folder, file)));
  if (path === null) return null;
  // The file can be a link: then it is the folder that it leads to.
  const folders = [path, realPath(path) as string].map((one) => relative(root, dirname(one)).replaceAll(sep, "/"));
  const outside = folders.find((folder) => examplePaths({ examples: [...examples, folder] }, root, file).includes(path));
  return outside === undefined ? null : { outside };
}

/** Null for what isn't there. */
function realPath(path: string): string | null {
  try {
    return realpathSync.native(path);
  } catch {
    return null;
  }
}

/** Whether a path is in a folder, with no part after it that starts with a dot. That includes `..`. */
function isVisibleIn(folder: string, path: string): boolean {
  const way = relative(folder, path);
  return !isAbsolute(way) && !way.split(sep).some((part) => part.startsWith("."));
}

/** The first of these that is a file. */
export const firstFile = (paths: readonly string[]): string | null =>
  paths.find((path) => statSync(path, { throwIfNoEntry: false })?.isFile()) ?? null;
