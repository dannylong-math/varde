/** Finds the web address of a header in the repository, for the links to the source. */
import { execFileSync } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import type { ResolvedOptions } from "../core/options.ts";

export interface SourceLinks {
  /** Addresses by the path that the model has, with `{line}` where the number of the line belongs. */
  urls: Record<string, string>;
  /** Why some or all are missing. */
  problem: string | null;
}

/** The folder with `.git` above a file. It is a file in worktrees and submodules. */
function repositoryOf(path: string): string | null {
  for (let folder = dirname(path); ; folder = dirname(folder)) {
    if (existsSync(join(folder, ".git"))) return folder;
    if (folder === dirname(folder)) return null;
  }
}

/** What git prints, or why it fails. */
function git(repository: string, ...args: string[]): { text: string } | { error: string } {
  // In a git hook, these say which repository to work on, and they win over `-C`. And if this is no repository after
  // all, git must not take one further up.
  const { GIT_DIR: _dir, GIT_WORK_TREE: _tree, GIT_INDEX_FILE: _index, ...env } = process.env;
  try {
    const text = execFileSync("git", ["-C", repository, ...args], { encoding: "utf8", env: { ...env, GIT_CEILING_DIRECTORIES: dirname(repository) }, stdio: ["ignore", "pipe", "pipe"], maxBuffer: 2 ** 28 });
    return { text };
  } catch (error) {
    // Its own message has the advice to follow, such as `git config --global --add safe.directory`.
    const { stderr, message } = error as Error & { stderr?: string };
    return { error: (stderr?.trim() || message).replace(/\s+/g, " ") };
  }
}

/** Where a file is on a website such as GitHub. Those that aren't known are taken to work like GitHub. */
function pattern(repo: string, ref: string): (path: string) => string {
  const base = repo.replace(/\/$|\.git$/, "");
  const { hostname } = new URL(repo);
  const encode = (path: string): string => path.split("/").map(encodeURIComponent).join("/");
  if (hostname.includes("bitbucket")) return (path) => `${base}/src/${encode(ref)}/${encode(path)}#lines-{line}`;
  const blob = hostname.includes("gitlab") ? "-/blob" : "blob";
  return (path) => `${base}/${blob}/${encode(ref)}/${encode(path)}#L{line}`;
}

/**
 * The headers need not be below the folder of the configuration, and that folder need not be the top of the
 * repository: `.git` says where that is.
 *
 * @param files Paths relative to `root`.
 * @param root Folder of the configuration.
 * @param headers All headers, relative to `root`: `repo` is about the repository that they are in.
 */
export function sourceLinks(files: readonly string[], root: string, { repo, ref, repoRoot }: Partial<Pick<ResolvedOptions, "repo" | "ref" | "repoRoot">>, headers: readonly string[] = files): SourceLinks {
  if (repo === undefined) return { urls: {}, problem: null };
  const given = repoRoot === undefined ? null : resolve(root, repoRoot);
  if (given !== null && !existsSync(given)) return { urls: {}, problem: `There are no links to the source, because the folder ${given} of the option \`repoRoot\` does not exist` };
  const top = given === null ? null : realpathSync(given);
  // Through links, because the repository has the file where it really is.
  const placeOf = (file: string) => {
    const path = realpathSync(resolve(root, file));
    return { file, path, repository: top === null ? repositoryOf(path) : path.startsWith(join(top, "/")) ? top : null };
  };
  const places = files.map(placeOf);
  const main = headers === files ? places : headers.map(placeOf);
  // Of several, the one with the configuration: others may be submodules, for which `repo` is not the address.
  const own = top ?? repositoryOf(join(realpathSync(root), "x"));
  const repository = main.some((place) => place.repository === own) ? own : main.find((place) => place.repository !== null)?.repository;
  if (!repository) return { urls: {}, problem: top === null
    ? "There are no links to the source, because the headers are not in a git repository. If they are a copy of one, such as a downloaded release, set `repoRoot` to the folder that corresponds to its root, and `ref` to its tag"
    : `There are no links to the source, because the headers are not in ${top}, the folder of the option \`repoRoot\`` };
  // Generated headers are often in the repository's folder, but not in the repository. Without git, all count as known.
  const listed = existsSync(join(repository, ".git")) ? git(repository, "ls-files", "-z") : null;
  if (listed !== null && "error" in listed) return { urls: {}, problem: `There are no links to the source, because git fails in ${repository}: ${listed.error}` };
  const head = ref === undefined ? git(repository, "rev-parse", "--verify", "--quiet", "HEAD") : { text: ref };
  if ("error" in head) return { urls: {}, problem: `There are no links to the source, because git can't tell which commit is checked out in ${repository}. Set \`ref\`` };
  const commit = head.text.trim();
  const address = pattern(repo, commit);
  const inRepository = (path: string): string => relative(repository, path).replaceAll(sep, "/");
  const known = listed && new Set(listed.text.split("\0"));
  const isInside = (place: (typeof places)[number]): boolean => place.repository === repository && (!known || known.has(inRepository(place.path)));
  const inside = places.filter(isInside);
  const outside = places.filter((place) => !isInside(place)).map(({ file }) => file);
  return {
    urls: Object.fromEntries(inside.map(({ file, path }) => [file, address(inRepository(path))])),
    problem: outside.length === 0 ? null : `There are no links to the source of ${outside.join(", ")}, because ${known ? "git does not have them in" : "they are not in"} ${repository}`,
  };
}
