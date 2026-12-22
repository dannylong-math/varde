import { fileURLToPath } from "node:url";
import { ESLint } from "eslint";
import tseslint from "typescript-eslint";
import { describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("../..", import.meta.url));

// The real configuration of the repo, without the rules that need types: those only work for files that exist.
const eslint = new ESLint({
  cwd: root,
  overrideConfig: [{ ...tseslint.configs.disableTypeChecked, languageOptions: { parserOptions: { projectService: false } } }],
});

const RULES = ["varde/boundaries", "no-restricted-globals", "no-restricted-properties", "no-restricted-syntax"];

/** What the boundary rules say about this code, if it were in this file. */
async function violations(path: string, code: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath: `${root}${path}` });
  if (!result) throw new Error(`ESLint ignores ${path}`);
  const broken = result.messages.filter((message) => message.fatal);
  expect(broken).toEqual([]);
  return result.messages.filter(({ ruleId }) => RULES.includes(ruleId ?? "")).map(({ message }) => message);
}

describe("import boundaries", { timeout: 60_000 }, () => {
  it.each([
    // Only src/clang calls libclang.
    ["src/core/new.ts", 'import koffi from "koffi";'],
    ["src/astro/new.ts", 'import koffi from "koffi";'],
    ["src/load/new.ts", 'import koffi from "koffi";'],
    ["src/cli/new.ts", 'import koffi from "koffi";'],
    // src/core is pure.
    ["src/core/new.ts", 'import { openClang } from "../clang/locate.ts";'],
    ["src/core/new.ts", 'import { loadModel } from "../load/load.ts";'],
    ["src/clang/new.ts", 'import { loadModel } from "../load/load.ts";'],
    ["src/core/new.ts", 'import { readFileSync } from "node:fs";'],
    ["src/core/new.ts", 'import { readFileSync } from "fs";'],
    ["src/core/deep/new.ts", 'import type { AstroIntegration } from "astro";'],
    ["src/core/new.ts", 'export { join } from "node:path";'],
    ["src/core/new.ts", 'export * from "node:os";'],
    ["src/core/new.ts", 'const fs = await import("node:fs");'],
    ["src/core/new.ts", 'type Stats = import("node:fs").Stats;'],
    ["src/core/new.ts", "const name = 'node:fs'; await import(name);"],
    ["src/core/new.ts", "const mode = process.env.MODE;"],
    ["src/core/new.ts", "const now = Date.now();"],
    ["src/core/new.ts", "const now = performance.now();"],
    ["src/core/new.ts", "const page = fetch('https://example.org');"],
    ["src/core/new.ts", "const chance = Math.random();"],
    ["src/core/new.ts", "const place = import.meta.url;"],
    ["src/core/new.ts", "const p = globalThis.process;"],
    // Nothing in src uses test or anything else outside it.
    ["src/core/new.ts", 'import { read } from "../../test/doxygen/read.ts";'],
    ["src/clang/new.ts", 'import { read } from "../../test/doxygen/read.ts";'],
    ["src/cli/new.ts", 'import { COMMIT } from "../../scripts/fetch-fugacity.js";'],
    ["src/index.ts", 'import { read } from "../test/doxygen/read.ts";'],
    // Starlight only in src/starlight.
    ["src/astro/new.ts", 'import type { StarlightPlugin } from "@astrojs/starlight/types";'],
    ["src/astro/new.ts", 'import { cppDocs } from "../starlight/index.ts";'],
    ["src/cli/new.ts", 'import { cppDocs } from "../starlight/index.ts";'],
    ["src/astro/components/New.astro", '---\nimport { Aside } from "@astrojs/starlight/components";\n---\n<Aside />'],
    ["src/index.ts", 'export { cppDocs } from "./starlight/index.ts";'],
    // No Bun-only APIs.
    ["src/cli/new.ts", "const file = Bun.file('a');"],
    ["src/clang/new.ts", 'import { dlopen } from "bun:ffi";'],
  ])("%s may not contain %s", async (path, code) => {
    expect(await violations(path, code)).toHaveLength(1);
  });

  it.each([
    ["src/core/new.ts", 'import type { RawDecl } from "./raw.ts"; import { z } from "zod";'],
    ["src/core/new.ts", 'import { markdownToMdast } from "satteri";'],
    ["src/clang/new.ts", 'import koffi from "koffi"; import { readFileSync } from "node:fs"; import "../core/raw.ts";'],
    ["src/core/new.ts", 'import katex from "katex";'],
    ["src/load/new.ts", 'import "../clang/read.ts"; import "../core/model.ts"; import { readFileSync } from "node:fs";'],
    ["src/cli/new.ts", 'import "../load/load.ts";'],
    ["src/astro/new.ts", 'import "../load/load.ts";'],
    ["src/astro/new.ts", 'import type { AstroIntegration } from "astro"; import "../core/model.ts"; import "../clang/locate.ts";'],
    ["src/astro/components/New.astro", '---\nimport type { Page } from "../../core/model.ts";\n---\n<p>Text</p>'],
    ["src/starlight/new.ts", 'import type { StarlightPlugin } from "@astrojs/starlight/types"; import "../astro/index.ts";'],
    ["src/cli/new.ts", 'import "../clang/locate.ts"; const { env } = process;'],
    ["src/core/new.test.ts", 'import { readFileSync } from "node:fs"; const now = Date.now();'],
  ])("%s may contain %s", async (path, code) => {
    expect(await violations(path, code)).toEqual([]);
  });

  it("wants a decision about each new folder", async () => {
    await expect(violations("src/new/index.ts", "const a = 1;")).rejects.toThrow("Add src/new to eslint/boundaries.js");
  });
});
