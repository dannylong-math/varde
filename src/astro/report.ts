/** The end of a build: the check of the finished pages, and one list of all problems. */
import type { Problem } from "../core/model.ts";
import { formatProblem } from "../core/format.ts";
import { Names } from "../core/guides/names.ts";
import { isFailure, isStrict } from "../core/severity.ts";
import { checkOutput } from "./check/check.ts";
import { readOutput } from "./check/output.ts";
import { backlinksOf } from "./guides/backlinks.ts";
import type { Backlink } from "./guides/backlinks.ts";
import type { Loaded } from "./loader.ts";
import { logProblems } from "./run.ts";
import type { Log, Run } from "./run.ts";
import { createUrls } from "./urls.ts";

/**
 * @param folder Astro's output folder.
 * @param loaded What the pages were made from.
 */
export async function checkBuild(folder: string, { model }: Loaded, { settings, options, guides, guideSettings, flexible, hasSearch }: Pick<Run, "settings" | "options" | "guides" | "guideSettings" | "flexible" | "hasSearch">): Promise<Problem[]> {
  const { base, route, ending } = settings;
  const urls = createUrls(base, route, ending);
  const backlinks = guideSettings ? backlinksOf(guides, guideSettings, { model, urls, names: new Names(model, options.namespaces) }) : new Map<string, Backlink[]>();
  return checkOutput({ model, base, urls, guides, backlinks, flexible, hasSearch: hasSearch ?? false, ...await readOutput(folder) });
}

/** Lists all problems, and throws if one of them stops the build. That message has only those. */
export function finishBuild({ problems, options }: Run, ci: boolean, logger: Log): void {
  const all = problems.all();
  const serious = all.filter((problem) => isFailure(problem, isStrict(options, ci)));
  logProblems(all.filter((problem) => !serious.includes(problem)), options.strict, ci, logger);
  if (serious.length === 0) return;
  const count = `${serious.length} ${serious.length === 1 ? "problem" : "problems"}`;
  const own = serious.some(({ rule }) => rule === "invariant") ? "\nThose with (invariant) are mistakes in varde. Please report them." : "";
  throw new Error(`varde found ${count}:\n${serious.map(formatProblem).join("\n")}${own}`);
}
