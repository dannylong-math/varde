import { execFileSync } from "node:child_process";
import { expect, it } from "vitest";
import { COMMIT } from "../../scripts/fetch-fugacity.js";
import { compileArguments, findFiles } from "../../src/clang/compile.ts";
import { openClang } from "../../src/clang/locate.ts";
import { doxygen, fugacity } from "../support/tools.ts";

it("has Doxygen 1.18.0", () => {
  expect(execFileSync(doxygen(), ["--version"], { encoding: "utf8" })).toMatch(/^1\.18\.0\b/);
});

it("has the pinned commit of Fugacity, without changes", () => {
  const git = (...args: string[]): string => execFileSync("git", ["-C", fugacity(), ...args], { encoding: "utf8" }).trim();
  expect(git("rev-parse", "HEAD")).toBe(COMMIT);
  expect(git("status", "--porcelain")).toBe("");
});

it("reads Fugacity's headers without a single message from Clang", () => {
  const { library, resourceDir } = openClang();
  const root = fugacity();
  const compile = { std: "c++23", includes: ["include"], defines: ["FUGACITY_DOCUMENTATION"] };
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
