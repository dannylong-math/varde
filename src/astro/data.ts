/** The site that the pages show: what the loader has read, with the settings of the integration. Vite loads this file. */
import { getEntry } from "astro:content";
import { ending, macros, route } from "virtual:varde/config";
import { formatProblem } from "../core/strict.ts";
import { COLLECTION } from "./collection.ts";
import type { Loaded } from "./loader.ts";
import { currentRun, isCI, logProblems } from "./run.ts";
import { createSite } from "./site.ts";
import type { Site } from "./site.ts";

let current: { json: string; site: Site } | null = null;

/** Reads the model again only when it has changed, which it does while the development server runs. */
export async function loadSite(): Promise<Site> {
  const entry = (await getEntry(COLLECTION, "model")) as { data: { json: string } } | undefined;
  if (!entry) {
    throw new Error(
      `There are no C++ pages to show. Add this to the collections in src/content.config.ts: ` +
        `${COLLECTION}: defineCollection({ loader: cppLoader() }), with cppLoader from "varde/loader"`,
    );
  }
  const { json } = entry.data;
  if (current?.json === json) return current.site;
  const { model, sources } = JSON.parse(json) as Loaded;
  const site = createSite({
    model,
    base: import.meta.env.BASE_URL,
    route,
    ending,
    macros,
    sourceUrl: ({ file, line }) => sources[file]?.replace("{line}", String(line)) ?? null,
    onProblem(problem) {
      const run = currentRun();
      if (!run) console.warn(formatProblem(problem));
      // A build lists them at the end.
      else if (run.problems.add("pages", problem) && run.command !== "build") logProblems([problem], run.options.strict, isCI(process.env), console);
    },
  });
  current = { json, site };
  return site;
}
