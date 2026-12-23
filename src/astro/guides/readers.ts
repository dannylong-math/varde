/** How the pages read guides and examples. Loaded only when a site has some, and where Vite doesn't see it. */
import { resolve } from "node:path";
import { examplePaths } from "../../load/examples.ts";
import type { Run } from "../run.ts";

/** @param run Asked each time, as the development server gets another one when it restarts. */
export function readers(run: () => Pick<Run, "options" | "root" | "live" | "loaded">): Pick<Run, "readGuide" | "readExample"> {
  return {
    readGuide: async (body, path, links) => {
      const { options, root } = run();
      return (await import("./files.ts")).readGuide(body, resolve(root, path), options.math.guides, links);
    },
    readExample: async (path) => {
      const { options, root, live, loaded } = run();
      live?.watchExamples(examplePaths(options, root, path));
      const headers = Object.keys(loaded?.sources ?? {});
      return (await import("./files.ts")).readExample(path, { options, root, headers });
    },
  };
}
