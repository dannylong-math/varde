/** Reads a project from disk into a model. The command line and Astro both start here. */
import { readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { readProgram } from "../clang/read.ts";
import { buildModel } from "../core/build/build.ts";
import { fillSnippets } from "../core/build/snippets.ts";
import type { Model } from "../core/model.ts";
import type { ResolvedOptions } from "../core/options.ts";

export interface Project {
  model: Model;
  /**
   * Absolute paths of the files that decide about the model, besides those that `headers` and `docs` name: included
   * headers and example files, also where a missing one was looked for.
   */
  inputs: string[];
}

/**
 * Mistakes in the headers are in `problems` of the model. Throws what `readProgram` throws, for mistakes in the setup.
 *
 * @param root Folder that relative paths in the options start from.
 */
export function loadProject(options: ResolvedOptions, root: string): Project {
  const examples = new Set<string>();
  const folders = [".", ...options.examples].map((folder) => resolve(root, folder));
  const read = (file: string): string | null => {
    const candidates = folders.map((folder) => resolve(folder, file));
    for (const candidate of candidates) examples.add(candidate);
    const path = candidates.find((candidate) => statSync(candidate, { throwIfNoEntry: false })?.isFile());
    return path === undefined ? null : readFileSync(path, "utf8");
  };
  const program = readProgram(options, root);
  const model = fillSnippets(buildModel(program, options), read);
  return { model, inputs: [...program.includes, ...examples] };
}

/** Only the model. */
export const loadModel = (options: ResolvedOptions, root: string): Model => loadProject(options, root).model;
