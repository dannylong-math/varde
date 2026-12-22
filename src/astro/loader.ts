/** Stage 7 of SPEC.md section 6.1: puts the model into Astro's content store. */
import type { Model } from "../core/model.ts";
import type { ResolvedOptions } from "../core/options.ts";
import { loadModel } from "../load/load.ts";
import { sourceLinks } from "../load/repository.ts";
import { isCI, logProblems } from "./run.ts";
import type { LoadContext, Run } from "./run.ts";

/** Id of the only entry in the collection. The pages need each other for links, so they are loaded together. */
export const ENTRY = "model";

export interface Loaded {
  model: Model;
  /** Address of each header in the repository, with `{line}` in it. */
  sources: Record<string, string>;
}

/** Reads everything from disk. A missing link to the source is one more problem in the model. */
export function readAll(options: ResolvedOptions, root: string): Loaded {
  const model = loadModel(options, root);
  const files = new Set(Object.values(model.symbols).map(({ location }) => location.file));
  const { urls, problem } = sourceLinks([...files], root, options);
  if (problem !== null) {
    model.problems.push({ rule: "missing-source", severity: "warning", message: problem, suggestion: null, file: null, line: 0, column: 0 });
  }
  return { model, sources: urls };
}

/**
 * Changes the store only after everything has been read, so that a failure halfway changes nothing.
 *
 * Astro keeps the store between builds. A failure must therefore stop a build: it would show old pages. In the
 * development server they stay, with an error in the log.
 */
export function loadPages(context: LoadContext, run: Run, read: typeof readAll = readAll): void {
  const started = performance.now();
  let loaded: Loaded;
  try {
    loaded = read(run.options, run.root);
  } catch (error) {
    if (run.command !== "dev" || !context.store.has(ENTRY)) throw error;
    context.logger.error(`The C++ pages are still the old ones, because the headers can't be read: ${error instanceof Error ? error.message : String(error)}`);
    return;
  }
  // Without what only this process needs: the names of hidden symbols, which would get into the files of a server.
  const stored: Loaded = { ...loaded, model: { ...loaded.model, suppressed: [], problems: [] } };
  // As text: Astro looks for images in every value of an entry, each time that a page asks for it.
  const json = JSON.stringify(stored);
  context.store.set({ id: ENTRY, data: { json }, digest: context.generateDigest(json) });
  run.loaded = loaded;
  const { pages, problems } = loaded.model;
  run.problems.set("model", problems);
  // A build lists them at the end, with those that turn up later.
  if (run.command !== "build") logProblems(run.problems.all(), run.options.strict, isCI(process.env), context.logger);
  context.logger.info(`Read ${Object.keys(pages).length} pages from ${Object.keys(loaded.model.files).length} headers in ${((performance.now() - started) / 1000).toFixed(1)} s`);
}
