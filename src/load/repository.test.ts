import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { sourceLinks } from "./repository.ts";

const repo = "https://github.com/me/lib";
let root: string;
const { GIT_DIR: _dir, GIT_WORK_TREE: _tree, GIT_INDEX_FILE: _index, ...env } = process.env;
const git = (folder: string, ...args: string[]) =>
  execFileSync("git", ["-C", folder, "-c", "user.name=a", "-c", "user.email=a@example.org", ...args], { encoding: "utf8", env }).trim();

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "varde-git-")));
  for (const folder of ["lib/include", "lib/docs/site", "other"]) mkdirSync(join(root, folder), { recursive: true });
  for (const file of ["lib/include/a b.hpp", "other/c.hpp"]) writeFileSync(join(root, file), "");
});
afterEach(() => rmSync(root, { recursive: true }));

it("links to the checked-out commit, from a site in a subfolder", () => {
  const lib = join(root, "lib");
  git(lib, "init", "--quiet");
  git(lib, "add", ".");
  git(lib, "commit", "--quiet", "--no-gpg-sign", "-m", "One");
  const commit = git(lib, "rev-parse", "HEAD");
  const files = ["../../include/a b.hpp"];
  const site = join(lib, "docs/site");
  expect(sourceLinks(files, site, { repo })).toEqual({ urls: { "../../include/a b.hpp": `${repo}/blob/${commit}/include/a%20b.hpp#L{line}` }, problem: null });
  const first = (options: { repo: string; ref?: string }) => Object.values(sourceLinks(files, site, options).urls)[0];
  expect(first({ repo: `${repo}.git`, ref: "release/1" })).toBe(`${repo}/blob/release/1/include/a%20b.hpp#L{line}`);
  expect(first({ repo: "https://gitlab.com/me/lib/", ref: "v1" })).toBe("https://gitlab.com/me/lib/-/blob/v1/include/a%20b.hpp#L{line}");
  expect(first({ repo: "https://bitbucket.org/me/lib", ref: "v1" })).toBe("https://bitbucket.org/me/lib/src/v1/include/a%20b.hpp#lines-{line}");

  const both = sourceLinks([...files, "../../../other/c.hpp"], site, { repo });
  expect(Object.keys(both.urls)).toEqual(files);
  expect(both.problem).toContain("no links to the source of ../../../other/c.hpp");
});

it("takes the repository that the site is in, also when the first header is from another one", () => {
  for (const name of ["lib", "other"]) {
    const folder = join(root, name);
    git(folder, "init", "--quiet");
    git(folder, "add", ".");
    git(folder, "commit", "--quiet", "--no-gpg-sign", "-m", "One");
  }
  const { urls, problem } = sourceLinks(["../other/c.hpp", "include/a b.hpp"], join(root, "lib"), { repo, ref: "v1" });
  expect(Object.keys(urls)).toEqual(["include/a b.hpp"]);
  expect(problem).toContain("../other/c.hpp");
});

it("has no links to files that git doesn't have, such as generated headers", () => {
  const lib = join(root, "lib");
  git(lib, "init", "--quiet");
  git(lib, "add", ".");
  git(lib, "commit", "--quiet", "--no-gpg-sign", "-m", "One");
  writeFileSync(join(lib, "include/größe.hpp"), "");
  writeFileSync(join(lib, "include/version.hpp"), "");
  git(lib, "add", "include/größe.hpp");
  const files = ["include/a b.hpp", "include/größe.hpp", "include/version.hpp"];
  const { urls, problem } = sourceLinks(files, lib, { repo, ref: "v1" });
  expect(Object.keys(urls)).toEqual(files.slice(0, 2));
  expect(problem).toContain("no links to the source of include/version.hpp");
});

it("takes the folder that the options name for headers outside git, such as a downloaded release", () => {
  const lib = join(root, "lib");
  const files = ["../../include/a b.hpp"];
  const site = join(lib, "docs/site");
  expect(sourceLinks(files, site, { repo, ref: "v1" }).problem).toContain("set `repoRoot` to the folder that corresponds to its root, and `ref` to its tag");
  const expected = { urls: { "../../include/a b.hpp": `${repo}/blob/v1/include/a%20b.hpp#L{line}` }, problem: null };
  expect(sourceLinks(files, site, { repo, ref: "v1", repoRoot: "../.." })).toEqual(expected);
  expect(sourceLinks(files, site, { repo, repoRoot: "../.." }).problem).toContain("Set `ref`");
  expect(sourceLinks(files, site, { repo, ref: "v1", repoRoot: "../nowhere" }).problem).toContain(`the folder ${join(lib, "docs/nowhere")} of the option \`repoRoot\` does not exist`);
  expect(sourceLinks(files, site, { repo, ref: "v1", repoRoot: "." }).problem).toContain(`not in ${site}, the folder of the option \`repoRoot\``);
  expect(sourceLinks([...files, "../../../other/c.hpp"], site, { repo, ref: "v1", repoRoot: "../.." })).toEqual({ ...expected, problem: `There are no links to the source of ../../../other/c.hpp, because they are not in ${lib}` });
  // The copy can be part of another repository, which `repo` is not about.
  git(root, "init", "--quiet");
  expect(sourceLinks(files, site, { repo, ref: "v1", repoRoot: "../.." })).toEqual(expected);
});

it("says why git fails, and then has no links, which could be wrong", () => {
  const lib = join(root, "lib");
  git(lib, "init", "--quiet");
  git(lib, "add", ".");
  writeFileSync(join(lib, "include/version.hpp"), "");
  git(lib, "config", "core.repositoryformatversion", "99");
  // As for a repository that belongs to someone else, which containers in CI often have.
  for (const options of [{ repo }, { repo, ref: "v1" }]) {
    const { urls, problem } = sourceLinks(["include/a b.hpp", "include/version.hpp"], lib, options);
    expect(urls).toEqual({});
    expect(problem).toMatch(/no links to the source, because git fails in .*lib: .*repo version/);
  }
});

// Bun looks for programs in the `PATH` that it was started with, so a test can't hide git from it.
it.skipIf(process.versions["bun"] !== undefined)("says so when git is not installed", () => {
  const lib = join(root, "lib");
  git(lib, "init", "--quiet");
  const { PATH } = process.env;
  process.env["PATH"] = "";
  try {
    expect(sourceLinks(["include/a b.hpp"], lib, { repo, ref: "v1" })).toEqual({ urls: {}, problem: expect.stringContaining("ENOENT") });
  } finally {
    process.env["PATH"] = PATH;
  }
});

it("takes the repository of the headers for an example, wherever that is", () => {
  const lib = join(root, "lib");
  git(root, "init", "--quiet");
  git(root, "add", "other");
  git(lib, "init", "--quiet");
  git(lib, "add", ".");
  expect(Object.keys(sourceLinks(["lib/include/a b.hpp"], root, { repo, ref: "v1" }).urls)).toEqual(["lib/include/a b.hpp"]);
  // The outer repository is not the one that `repo` is about.
  expect(sourceLinks(["other/c.hpp"], root, { repo, ref: "v1" }, ["lib/include/a b.hpp"]).urls).toEqual({});
  expect(sourceLinks(["lib/include/a b.hpp"], root, { repo, ref: "v1" }, ["lib/include/a b.hpp"]).urls).toEqual({ "lib/include/a b.hpp": `${repo}/blob/v1/include/a%20b.hpp#L{line}` });
});

it("has no links without the address of a repository, or without a repository or a commit", () => {
  const other = join(root, "other");
  expect(sourceLinks(["c.hpp"], other, {})).toEqual({ urls: {}, problem: null });
  expect(sourceLinks(["c.hpp"], other, { repo }).problem).toContain("not in a git repository");
  git(other, "init", "--quiet");
  expect(sourceLinks(["c.hpp"], other, { repo }).problem).toContain("Set `ref`");
});
