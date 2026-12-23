/** Stage 7 of SPEC.md section 6.1: puts the model into Astro's content store. */
import type { Model } from "../core/model.ts";
import type { ResolvedOptions } from "../core/options.ts";
import { loadProject } from "../load/load.ts";
import { sourceLinks } from "../load/repository.ts";
import { REFRESH } from "./live.ts";
import { isCI, logProblems, showModel } from "./run.ts";
import type { LoadContext, Run } from "./run.ts";

/** Id of the only entry in the collection. The pages need each other for links, so they are loaded together. */
export const ENTRY = "model";

export interface Loaded {
  model: Model;
  /** Address of each header in the repository, with `{line}` in it. */
  sources: Record<string, string>;
  /** Absolute paths of the pictures in the comments, by `Image.asset`. Not in the store. */
  images?: Record<string, string>;
  /** Set in the store, which doesn't say what has been left out, when something has been. */
  hasHidden?: boolean;
}

/** Reads everything from disk. A missing link to the source is one more problem in the model. */
export function readProject(options: ResolvedOptions, root: string): { loaded: Loaded; inputs: string[] } {
  const { model, inputs, images } = loadProject(options, root);
  const files = new Set(Object.values(model.symbols).map(({ location }) => location.file));
  const { urls, problem } = sourceLinks([...files], root, options);
  if (problem !== null) {
    model.problems.push({ rule: "missing-source", severity: "warning", message: problem, suggestion: null, file: null, line: 0, column: 0 });
  }
  return { loaded: { model, sources: urls, images }, inputs };
}

export const readAll = (options: ResolvedOptions, root: string): Loaded => readProject(options, root).loaded;

/**
 * Changes the store only after everything has been read, so that a failure halfway changes nothing.
 *
 * Astro keeps the store between builds. A failure must therefore stop a build: it would show old pages. In the
 * development server they stay, with an error in the log.
 */
export async function loadPages(context: LoadContext, run: Run, read: typeof readAll = readAll): Promise<void> {
  if (!run.live) {
    const started = performance.now();
    showModel(run, read(run.options, run.root));
    const { pages, files } = (run.loaded as unknown as Loaded).model;
    // A build lists them at the end, with those that turn up later.
    if (run.command !== "build") logProblems(run.problems.all(), run.options.strict, isCI(process.env), context.logger);
    context.logger.info(`Read ${Object.keys(pages).length} pages from ${Object.keys(files).length} headers in ${((performance.now() - started) / 1000).toFixed(1)} s`);
  } else if (context.refreshContextData?.["varde"] !== REFRESH.context.varde) {
    try {
      await run.live.update();
    } catch (error) {
      // It has been reported.
      if (!run.loaded && !context.store.has(ENTRY)) throw error;
    }
  }
  // Also when it is the old one: Astro empties the store when the configuration has changed.
  if (!run.loaded) return;
  // Without what only this process needs: the names of hidden symbols and the paths on this computer, which would get into the files of a server.
  const { images: _images, ...loaded } = run.loaded;
  const stored: Loaded = { ...loaded, model: { ...run.loaded.model, suppressed: [], problems: [] }, hasHidden: run.loaded.model.suppressed.length > 0 };
  // As text: Astro looks for images in every value of an entry, each time that a page asks for it.
  // Left out where it is not needed. The digest still changes with it, and also says whether it is there: Astro keeps an entry with the same one.
  const json = JSON.stringify(stored);
  context.store.set({ id: ENTRY, data: { json: run.isWhole ? "" : json }, digest: context.generateDigest(`${run.isWhole ? "without " : ""}${json}`) });
}
