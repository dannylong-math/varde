/** Reads a project from disk into a model. The command line and Astro both start here. */
import { readFileSync } from "node:fs";
import { readProgram } from "../clang/read.ts";
import { buildModel } from "../core/build/build.ts";
import { fillSnippets } from "../core/build/snippets.ts";
import type { Model } from "../core/model.ts";
import type { ResolvedOptions } from "../core/options.ts";
import { examplePaths, firstFile, outsideExample } from "./examples.ts";
import type { OutsideExample } from "./examples.ts";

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
  const read = (file: string): string | OutsideExample | null => {
    const candidates = examplePaths(options, root, file);
    for (const candidate of candidates) examples.add(candidate);
    const path = firstFile(candidates);
    return path === null ? outsideExample(options, root, file) : readFileSync(path, "utf8");
  };
  const program = readProgram(options, root);
  // Not through `read`: headers can be outside the folders that examples may come from.
  const headers = new Map(program.files.map(({ path, text }) => [path, text]));
  const model = fillSnippets(buildModel(program, options), read, headers);
  return { model, inputs: [...program.includes, ...examples] };
}

/** Only the model. */
export const loadModel = (options: ResolvedOptions, root: string): Model => loadProject(options, root).model;
