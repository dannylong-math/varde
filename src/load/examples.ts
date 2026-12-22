/** Finds example files, for `@snippet` in comments and `<CppSnippet>` in guides. */
import { statSync } from "node:fs";
import { resolve } from "node:path";
import type { ResolvedOptions } from "../core/options.ts";

/** Where a file can be, in the order in which to look: the project's own folder, and then those of `examples`. */
export const examplePaths = ({ examples }: Pick<ResolvedOptions, "examples">, root: string, file: string): string[] =>
  [".", ...examples].map((folder) => resolve(root, folder, file));

/** The first of these that is a file. */
export const firstFile = (paths: readonly string[]): string | null =>
  paths.find((path) => statSync(path, { throwIfNoEntry: false })?.isFile()) ?? null;
