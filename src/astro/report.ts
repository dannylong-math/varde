/** The end of a build: the check of the finished pages, and one list of all problems. */
import type { Problem } from "../core/model.ts";
import { formatProblem, stopsBuild } from "../core/strict.ts";
import { checkOutput } from "./check/check.ts";
import { readOutput } from "./check/output.ts";
import type { Loaded } from "./loader.ts";
import { logProblems } from "./run.ts";
import type { Log, Run } from "./run.ts";
import { createUrls } from "./urls.ts";
import type { Ending } from "./urls.ts";

/**
 * @param folder Astro's output folder.
 * @param loaded What the pages were made from.
 */
export function checkBuild(folder: string, { model }: Loaded, { base, route, ending }: { base: string; route: string; ending: Ending }): Problem[] {
  return checkOutput({ model, base, urls: createUrls(base, route, ending), ...readOutput(folder) });
}

/** Lists all problems, and throws if one of them stops the build. That message has only those. */
export function finishBuild({ problems, options }: Run, ci: boolean, logger: Log): void {
  const all = problems.all();
  const serious = all.filter((problem) => stopsBuild(problem, options.strict, ci));
  logProblems(all.filter((problem) => !serious.includes(problem)), options.strict, ci, logger);
  if (serious.length === 0) return;
  const count = `${serious.length} ${serious.length === 1 ? "problem" : "problems"}`;
  const own = serious.some(({ rule }) => rule === "invariant") ? "\nThose with (invariant) are mistakes in varde. Please report them; until then, `strict: \"never\"` lets the build pass." : "";
  throw new Error(`varde found ${count}:\n${serious.map(formatProblem).join("\n")}${own}`);
}
