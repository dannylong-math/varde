/** `varde lint`: the problems of SPEC.md section 10.1, without building a site. */
import { realpathSync } from "node:fs";
import { isAbsolute, relative, resolve, sep } from "node:path";
import type { Model, Problem } from "../core/model.ts";
import { isCI, isFailure, isStrict } from "../core/severity.ts";
import { loadModel } from "../load/load.ts";
import { loadConfig } from "./config.ts";

/** What `--json` prints. The README describes it; a change that breaks readers needs a new version. */
export interface LintReport {
  version: 1;
  /** Whether warnings count as errors here, by the option `strict`. */
  strict: boolean;
  /** Whether one of `problems` makes the command fail. */
  failed: boolean;
  /**
   * In the order of the headers. `file` is relative to the current folder, with forward slashes, or absolute for a file
   * that is not one of yours, such as a system header. It is null, with line and column 0, for problems with the options. Lines and columns count from 1, columns in UTF-16 units.
   */
  problems: Problem[];
  /** How many problems there are in other places than the files that were asked for. They don't make the command fail. */
  elsewhere: number;
  /** How many of those are errors. With one in another header, types can be wrong in this one too. */
  errorsElsewhere: number;
  /** Files that were asked for, but that are not among `headers` and `docs` of the config. As they were given. */
  unknownFiles: string[];
}

export interface LintOptions {
  cwd: string;
  config: string | undefined;
  /** Report only what is in these files. All headers are read in any case, because comments link to each other. None means all. */
  files: readonly string[];
  env?: Readonly<Record<string, string | undefined>>;
}

export async function lint({ cwd, config, files, env = process.env }: LintOptions): Promise<LintReport> {
  const { options, root } = await loadConfig(cwd, config);
  return report(loadModel(options, root), { cwd, root, files, strict: isStrict(options, isCI(env)) });
}

/** Follows links, so that one file has one name. */
function realPath(path: string): string {
  try {
    return realpathSync.native(path);
  } catch {
    return path;
  }
}

export function report(
  { files: read, problems: all }: Pick<Model, "files" | "problems">,
  { cwd, root, files, strict }: { cwd: string; root: string; files: readonly string[]; strict: boolean },
): LintReport {
  const readPaths = new Set(Object.keys(read).map((path) => realPath(resolve(root, path))));
  const asked = new Set(files.map((file) => realPath(resolve(cwd, file))));
  const isAsked = ({ file }: Problem): boolean => files.length === 0 || (file !== null && asked.has(realPath(resolve(root, file))));
  const show = (file: string): string => (isAbsolute(file) ? file : relative(cwd, resolve(root, file)).replaceAll(sep, "/"));
  const others = all.filter((problem) => !isAsked(problem));
  const problems = all.filter(isAsked).map((problem) => ({ ...problem, file: problem.file === null ? null : show(problem.file) }));
  return {
    version: 1, strict,
    failed: problems.some((problem) => isFailure(problem, strict)),
    problems,
    elsewhere: others.length,
    errorsElsewhere: others.filter(({ severity }) => severity === "error").length,
    unknownFiles: files.filter((file) => !readPaths.has(realPath(resolve(cwd, file)))),
  };
}

const count = (number: number, one: string): string => `${number} ${one}${number === 1 ? "" : "s"}`;

/** The report for people. Terminals and editors turn `file:line:column` into a link. */
export function formatReport({ problems, strict, failed, elsewhere, errorsElsewhere }: LintReport): string {
  const lines = problems.flatMap(({ rule, severity, message, suggestion, file, line, column }) => [
    `${file === null ? "options" : line === 0 ? file : `${file}:${line}:${column}`}  ${severity}  ${rule}`,
    `    ${message.replaceAll("\n", "\n    ")}`,
    ...(suggestion === null ? [] : [`    Fix: ${suggestion}`]),
    "",
  ]);
  const errors = problems.filter(({ severity }) => severity === "error").length;
  const parts = [...(errors > 0 ? [count(errors, "error")] : []), ...(problems.length > errors ? [count(problems.length - errors, "warning")] : [])];
  lines.push(parts.length > 0 ? `${parts.join(" and ")} found.` : elsewhere > 0 ? "No problems found in these files." : "No problems found.");
  if (failed && strict && errors === 0) lines.push("Warnings count as errors here, because of the option `strict`.");
  if (elsewhere > 0) {
    const errors = errorsElsewhere > 0 ? `. ${errorsElsewhere} of them ${errorsElsewhere === 1 ? "is an error" : "are errors"}, which can make this result wrong` : "";
    lines.push(`Not shown: ${count(elsewhere, "problem")} in other files or in the options${errors}.`);
  }
  return lines.join("\n");
}
