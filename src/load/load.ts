/** Reads a project from disk into a model. The command line and Astro both start here. */
import { readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { readProgram } from "../clang/read.ts";
import { buildModel } from "../core/build/build.ts";
import { fillSnippets } from "../core/build/snippets.ts";
import type { Model } from "../core/model.ts";
import type { ResolvedOptions } from "../core/options.ts";

/**
 * Mistakes in the headers are in `problems` of the result. Throws what `readProgram` throws, for mistakes in the setup.
 *
 * @param root Folder that relative paths in the options start from.
 */
export function loadModel(options: ResolvedOptions, root: string): Model {
  const folders = [".", ...options.examples].map((folder) => resolve(root, folder));
  const read = (file: string): string | null => {
    const path = folders.map((folder) => resolve(folder, file)).find((candidate) => statSync(candidate, { throwIfNoEntry: false })?.isFile());
    return path === undefined ? null : readFileSync(path, "utf8");
  };
  return fillSnippets(buildModel(readProgram(options, root), options), read);
}
