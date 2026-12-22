/** Reads a project from disk into a model. The command line and Astro both start here. */
import { readFileSync } from "node:fs";
import { readProgram } from "../clang/read.ts";
import { buildModel } from "../core/build/build.ts";
import { fillSnippets } from "../core/build/snippets.ts";
import type { Model } from "../core/model.ts";
import type { ResolvedOptions } from "../core/options.ts";
import { examplePaths, firstFile } from "./examples.ts";

/**
 * Mistakes in the headers are in `problems` of the result. Throws what `readProgram` throws, for mistakes in the setup.
 *
 * @param root Folder that relative paths in the options start from.
 */
export function loadModel(options: ResolvedOptions, root: string): Model {
  const read = (file: string): string | null => {
    const path = firstFile(examplePaths(options, root, file));
    return path === null ? null : readFileSync(path, "utf8");
  };
  const program = readProgram(options, root);
  // Not through `read`: headers can be outside the folders that examples may come from.
  return fillSnippets(buildModel(program, options), read, new Map(program.files.map(({ path, text }) => [path, text])));
}
