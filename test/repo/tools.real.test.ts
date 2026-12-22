import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { COMMIT, git } from "../../scripts/fetch-fugacity.js";
import { compileArguments, findFiles } from "../../src/clang/compile.ts";
import { openClang } from "../../src/clang/locate.ts";
import { doxygen, fugacity } from "../support/tools.ts";

it("has Doxygen 1.18.0", () => {
  expect(execFileSync(doxygen(), ["--version"], { encoding: "utf8" })).toMatch(/^1\.18\.0\b/);
});

it("has the pinned commit of Fugacity, without changes", () => {
  fugacity();
  expect(git("rev-parse", "HEAD")).toBe(COMMIT);
  expect(git("status", "--porcelain")).toBe("");
});

it("fetches Fugacity without touching the repository that a git hook runs for", () => {
  const other = mkdtempSync(join(tmpdir(), "varde-git-"));
  try {
    const script = fileURLToPath(new URL("../../scripts/fetch-fugacity.js", import.meta.url));
    const env = {
      ...process.env,
      GIT_DIR: join(other, "git"),
      GIT_WORK_TREE: join(other, "tree"),
      GIT_INDEX_FILE: join(other, "index"),
    };
    execFileSync(process.execPath, [script], { env });
    expect(readdirSync(other)).toEqual([]);
  } finally {
    rmSync(other, { recursive: true });
  }
});

it("reads Fugacity's headers without a single message from Clang", () => {
  const { library, resourceDir } = openClang();
  const root = fugacity();
  const compile = { std: "c++23", includes: ["include"], defines: ["FUGACITY_DOCUMENTATION"], arguments: [] };
  const headers = findFiles(["include/**/*.hpp"], root);
  expect(headers.length).toBeGreaterThan(10);
  const file = `${root}/all.cpp`;
  const text = headers.map((path) => `#include "${path}"\n`).join("");
  const messages = library.parse(
    { file, args: compileArguments(compile, root, resourceDir), unsaved: { [file]: text } },
    (unit) => unit.diagnostics(),
  );
  expect(messages).toEqual([]);
});
