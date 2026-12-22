/** Finds the web address of a header in the repository, for the links to the source. */
import { execFileSync } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";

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

function checkedOut(repository: string): string | null {
  // In a git hook, these say which repository to work on, and they win over `-C`.
  const { GIT_DIR: _dir, GIT_WORK_TREE: _tree, GIT_INDEX_FILE: _index, ...env } = process.env;
  try {
    return execFileSync("git", ["-C", repository, "rev-parse", "HEAD"], { encoding: "utf8", env, stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return null;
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
 */
export function sourceLinks(files: readonly string[], root: string, { repo, ref }: { repo?: string | undefined; ref?: string | undefined }): SourceLinks {
  if (repo === undefined) return { urls: {}, problem: null };
  // Through links, because the repository has the file where it really is.
  const places = files.map((file) => {
    const path = realpathSync(resolve(root, file));
    return { file, path, repository: repositoryOf(path) };
  });
  const repository = places.find((place) => place.repository !== null)?.repository;
  if (!repository) return { urls: {}, problem: "There are no links to the source, because the headers are not in a git repository" };
  const commit = ref ?? checkedOut(repository);
  if (commit === null) {
    return { urls: {}, problem: `There are no links to the source, because git can't tell which commit is checked out in ${repository}. Set \`ref\`` };
  }
  const address = pattern(repo, commit);
  const inside = places.filter((place) => place.repository === repository);
  const outside = places.filter((place) => place.repository !== repository).map(({ file }) => file);
  return {
    urls: Object.fromEntries(inside.map(({ file, path }) => [file, address(relative(repository, path).replaceAll(sep, "/"))])),
    problem: outside.length === 0 ? null : `There are no links to the source of ${outside.join(", ")}, which is not in the repository ${repository}`,
  };
}
