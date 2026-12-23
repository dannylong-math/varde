/** Loaded by the pages in each of Astro's workers, and nowhere else: see `crew.ts`. */
import { openReports, sharedRun } from "./crew.ts";
import type { Shared } from "./crew.ts";
import type { Guide } from "./guides/backlinks.ts";
import { readers } from "./guides/readers.ts";
import type { Loaded } from "./loader.ts";
import { currentRun, Problems, startRun } from "./run.ts";
import type { Run } from "./run.ts";

function createRun({ options, root, settings, guideSettings, loaded: memory }: Shared): Run {
  // A copy, because a decoder does not take shared memory.
  const loaded = JSON.parse(Buffer.from(memory).toString("utf8")) as Loaded;
  const problems = new Problems();
  problems.set("model", loaded.model.problems);
  const report = openReports();
  problems.onChange = (type, source, list) => report({ type, source, problems: list });
  let guides: readonly Guide[] = [];
  let hasSearch: boolean | undefined;
  let hasRendered = false;
  const run: Run = {
    options, root, settings, guideSettings, loaded, problems,
    command: "build", live: null, flexible: [], isWhole: true,
    get guides() { return guides; },
    set guides(value) {
      guides = value;
      report({ type: "guides", guides });
    },
    // These two are set for each page.
    get hasSearch() { return hasSearch ?? false; },
    set hasSearch(value) {
      if (value !== hasSearch) report({ type: "search", hasSearch: value });
      hasSearch = value;
    },
    get hasRendered() { return hasRendered; },
    set hasRendered(value) {
      if (value && !hasRendered) report({ type: "rendered" });
      hasRendered = value;
    },
    ...readers(() => run),
    load: () => Promise.reject(new Error("Only the main thread reads the headers")),
  };
  return run;
}

const shared = sharedRun();
if (shared && !currentRun()) startRun(createRun(shared));
