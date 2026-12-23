/**
 * After Claude edits a C++ header, runs `varde lint` and tells Claude what is wrong in that file.
 *
 * It says nothing when there is nothing wrong, here or as an error elsewhere, when the project does not use varde, and when the file is not one of
 * the documented headers. It never stops an edit: when it fails itself, it says so and exits normally.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";

const HEADER = /\.(?:h|hh|hp|hpp|hxx|h\+\+|inl|ipp|tpp|txx|cuh|dox)$/i;
const CONFIG = "varde.config.mjs";
/** For all configs together. Claude Code stops the hook after 30 s, and then nobody would hear why. */
const TIME_LIMIT = 25_000;
const DEADLINE = Date.now() + TIME_LIMIT;
/** Claude Code shows only the start of longer texts than 10,000 characters. */
const [MOST_PROBLEMS, MOST_CHARACTERS] = [20, 9_000];

/** @typedef {{ rule: string, message: string, suggestion: string | null, line: number, column: number }} Problem */
/** @typedef {{ version: number, problems: Problem[], errorsElsewhere?: number, unknownFiles: string[] }} Report */

/** @param {{ context: string, user?: string }} message */
function say({ context, user }) {
  const hookSpecificOutput = { hookEventName: "PostToolUse", additionalContext: context };
  console.log(JSON.stringify({ ...(user === undefined ? {} : { systemMessage: user }), hookSpecificOutput }));
}

/** @param {string} folder */
function* upwards(folder) {
  for (let last = ""; folder !== last; folder = dirname(folder)) {
    yield folder;
    last = folder;
  }
}

/** @param {string} folder */
function subfolders(folder) {
  try {
    return readdirSync(folder, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith(".") && entry.name !== "node_modules")
      .map(({ name }) => join(folder, name));
  } catch {
    // A folder that can't be read.
    return [];
  }
}

/**
 * The config files that may be about a header, the nearest first. The website, with the config, is often in a folder
 * next to the one with the headers, such as `site` or `docs/site`. So this also looks two levels down from each
 * folder around the header.
 *
 * @param {string} file @param {string} top Where to stop: a folder around the file.
 */
function findConfigs(file, top) {
  const around = [...upwards(dirname(file))];
  const configs = new Set();
  for (const folder of around.slice(0, around.indexOf(top) + 1)) {
    const below = subfolders(folder);
    for (const candidate of [folder, ...below, ...below.flatMap(subfolders)]) {
      const path = join(candidate, CONFIG);
      if (existsSync(path)) configs.add(path);
    }
  }
  return /** @type {string[]} */ ([...configs]);
}

/**
 * The `varde` that the project itself has installed.
 * @param {string} config
 */
function findProgram(config) {
  for (const folder of upwards(dirname(config))) {
    const varde = join(folder, "node_modules", "varde");
    if (!existsSync(join(varde, "package.json"))) continue;
    const program = join(varde, JSON.parse(readFileSync(join(varde, "package.json"), "utf8")).bin.varde);
    if (!existsSync(program)) throw new Error(`${program} does not exist. A copy of the repository needs \`bun run build\``);
    return program;
  }
  throw new Error(`varde is not installed for ${config}. Install it in that folder, for example with npm install`);
}

/**
 * @param {string} file @param {string} config
 * @returns {Report}
 */
function lint(file, config) {
  // Without a shell, so any file name is safe. An absolute path can't look like an option.
  const { stdout, stderr, error, signal } = spawnSync(process.execPath, [findProgram(config), "lint", "--json", "--config", config, file], {
    cwd: dirname(config), encoding: "utf8", timeout: Math.max(1, DEADLINE - Date.now()), killSignal: "SIGKILL", maxBuffer: 2 ** 28, windowsHide: true,
  });
  if (error) throw /** @type {NodeJS.ErrnoException} */ (error).code === "ETIMEDOUT" ? new Error(`varde lint took more than ${TIME_LIMIT / 1000} s`) : error;
  // Exit code 1 can also mean that it found something, so look at what it wrote.
  if (stdout.trim() === "") throw new Error(stderr.trim() || `varde lint stopped without a result (${signal ?? "no signal"})`);
  let report;
  try {
    report = JSON.parse(stdout);
  } catch {
    throw new Error(`varde lint wrote something else than a report: ${stdout.trim().slice(0, 200)}`);
  }
  if (report.version !== 1) throw new Error("This plugin does not fit the installed version of varde. Update both");
  return report;
}

/** Follows links, so that one folder has one name. @param {string} path */
function realPath(path) {
  try {
    return realpathSync.native(path);
  } catch {
    return path;
  }
}

/** @param {string} file @param {string} folder */
function isInside(file, folder) {
  const path = relative(folder, file);
  return !isAbsolute(path) && !/^\.\.(?:[/\\]|$)/.test(path);
}

/** The root of the repository around a folder. @param {string} folder */
const findRepository = (folder) => [...upwards(folder)].find((candidate) => existsSync(join(candidate, ".git")));

/**
 * The `.git` folder that a repository shares with its worktrees. A `.git` file may claim anything, so a worktree counts
 * only when that folder knows it.
 *
 * @param {string} repository
 */
function sharedGit(repository) {
  const git = join(repository, ".git");
  try {
    const own = realPath(resolve(repository, (/^gitdir: (.+)/.exec(readFileSync(git, "utf8")) ?? [])[1] ?? ".git"));
    const isWorktree = basename(dirname(own)) === "worktrees" && realPath(resolve(own, readFileSync(join(own, "gitdir"), "utf8").trim())) === git;
    return isWorktree ? dirname(dirname(own)) : own;
  } catch {
    // A folder, as in most repositories, or a file that git doesn't understand either.
    return realPath(git);
  }
}

/**
 * How far from a header to look for a config. That file and the program next to it are run, so they must belong to the
 * project that the user works in: its folder, the repository around it, or a worktree of that.
 *
 * @param {string} file @param {string} project
 * @returns {{ top: string, isForeign: boolean } | null} Foreign is another repository in the project. Null is elsewhere.
 */
function findTop(file, project) {
  const repository = findRepository(dirname(file));
  if (repository === undefined) return isInside(file, project) ? { top: project, isForeign: false } : null;
  const own = findRepository(project);
  if (repository === own || (own !== undefined && sharedGit(repository) === sharedGit(own))) return { top: repository, isForeign: false };
  return isInside(file, project) ? { top: repository, isForeign: true } : null;
}

/** @param {string} name @param {Problem[]} problems */
function describe(name, problems) {
  const lines = [`varde lint found ${problems.length === 1 ? "a problem" : `${problems.length} problems`} in ${name}:`];
  let shown = 0;
  for (const { rule, message, suggestion, line, column } of problems.slice(0, MOST_PROBLEMS)) {
    const text = `- ${line}:${column} ${rule}: ${message}${suggestion === null ? "" : `. ${suggestion}`}`;
    if (shown > 0 && lines.join("\n").length + text.length > MOST_CHARACTERS) break;
    lines.push(text.slice(0, MOST_CHARACTERS));
    shown++;
  }
  if (shown < problems.length) lines.push(`- and ${problems.length - shown} more. Run varde lint to see them all`);
  lines.push(
    "Correct the comments and leave the code as it is. Don't guess a unit or a physical meaning to satisfy a rule. " +
      "`clang-error` is about the code: ignore it while an edit in several steps is unfinished.",
  );
  return lines.join("\n");
}

function main() {
  const { tool_input: input, cwd } = JSON.parse(readFileSync(0, "utf8"));
  if (typeof input?.file_path !== "string" || !HEADER.test(input.file_path)) return;
  const file = realPath(resolve(cwd, input.file_path));
  // Not `cwd` if there is a choice, because that changes when Claude goes to another folder.
  const project = realPath(process.env["CLAUDE_PROJECT_DIR"] || cwd);
  const found = findTop(file, project);
  if (found === null) return;
  const name = isInside(file, project) ? relative(project, file) : file;
  const configs = findConfigs(file, found.top);
  if (found.isForeign) {
    if (configs.length > 0) {
      say({ context: `varde did not check ${name}, because it is in another repository inside this project, and checking runs the code in ${CONFIG} there. The user can start Claude Code in that repository to have it checked.` });
    }
    return;
  }
  /** @type {unknown[]} */
  const failures = [];
  for (const config of configs) {
    try {
      const { problems, errorsElsewhere = 0, unknownFiles } = lint(file, config);
      if (unknownFiles.length > 0) continue;
      const texts = [
        ...(problems.length > 0 ? [describe(name, problems)] : []),
        ...(errorsElsewhere > 0 ? [`varde lint found ${errorsElsewhere === 1 ? "an error" : `${errorsElsewhere} errors`} in other headers or in the options, which can make its result for ${name} wrong. Run varde lint without file names to see ${errorsElsewhere === 1 ? "it" : "them"}.`] : []),
      ];
      if (texts.length > 0) say({ context: texts.join("\n") });
      return;
    } catch (error) {
      // Another config may be the one for this header.
      failures.push(error);
    }
  }
  if (failures.length > 0) throw failures[0];
}

try {
  main();
} catch (error) {
  const reason = error instanceof Error ? error.message : String(error);
  const text = `The varde plugin could not check the documentation comments of this file: ${reason.slice(0, 2_000)}`;
  say({ context: `${text}\nThe edit itself is done. Don't try to repair this unless the user asks.`, user: text });
}
