/** What `src/content.config.ts` needs. Vite loads this file, so it must not import what reads C++. */
import { currentRun } from "./run.ts";
import type { LoadContext } from "./run.ts";

/** The name that the collection must have. */
export const COLLECTION = "cpp";

/**
 * The content loader. Astro does not let integrations add collections, so a site has to do that itself, in
 * `src/content.config.ts`:
 *
 * ```ts
 * import { cppLoader } from "varde/loader";
 * export const collections = { cpp: defineCollection({ loader: cppLoader() }) };
 * ```
 */
export function cppLoader(): { name: string; load: (context: LoadContext) => Promise<void> } {
  return {
    name: "varde",
    load: async (context) => {
      const run = currentRun();
      if (!run) throw new Error("cppLoader() needs the options of varde: add cppDocs(…) to Starlight's plugins, or varde(…) to Astro's integrations");
      await run.load(context);
    },
  };
}
