/** Keeps the skill of the Claude Code plugin true: what it shows must pass the linter, and what it names must exist. */
import { existsSync, globSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { visitDocs } from "../../src/core/build/tree.ts";
import { parseUnit } from "../../src/core/comments/units.ts";
import type { Model } from "../../src/core/model.ts";
import { parseOptions } from "../../src/core/options.ts";
import { loadModel } from "../../src/load/load.ts";

const SKILL = fileURLToPath(new URL("../../claude-plugin/skills/cpp-doc-comments/", import.meta.url));
const read = (path: string): string => readFileSync(SKILL + path, "utf8");
const pages = globSync("**/*.md", { cwd: SKILL }).toSorted();
const examples = globSync("examples/*.hpp", { cwd: SKILL }).toSorted();

interface CodeBlock {
  name: string;
  info: string;
  text: string;
}
/** All fenced code, with where it starts. */
const blocks = pages.flatMap((page): CodeBlock[] => {
  const text = read(page);
  return [...text.matchAll(/^```(.*)\n([^]*?)\n```$/gm)].map(({ index, 1: info = "", 2: code = "" }) => ({
    name: `${page}:${text.slice(0, index).split("\n").length}`, info, text: `${code}\n`,
  }));
});

/** Reads one header with every rule on, also those that are off by default. */
const modelOf = (header: string, root: string): Model =>
  loadModel(parseOptions({ headers: [header], namespaces: ["::"], examples: [`${SKILL}examples`], lint: { undocumented: true } }), root);

/** Units that are not at the end of a description, which the linter can't tell from ordinary text. */
function lostUnits({ symbols }: Model): string[] {
  const lost: string[] = [];
  const inline = (node: { type: string; text?: string }): void => {
    if (node.type !== "text") return;
    for (const [bracket, unit = ""] of (node.text ?? "").matchAll(/\[([^\]]*)\]/g)) if (parseUnit(unit)) lost.push(bracket);
  };
  for (const { docs } of Object.values(symbols)) if (docs) visitDocs(docs, { inline });
  return lost;
}

function check(model: Model): void {
  expect(model.problems).toEqual([]);
  expect(lostUnits(model)).toEqual([]);
  // Otherwise a mistake here could make a check of nothing at all.
  expect([...Object.values(model.symbols), ...Object.values(model.groups)].some(({ docs }) => docs !== null)).toBe(true);
}

it("notices a unit in the wrong place", () => {
  const root = mkdtempSync(join(tmpdir(), "varde-skill-"));
  try {
    writeFileSync(join(root, "a.hpp"), "/// Goes.\n/// @param x Fractions [-]. Held constant.\nvoid go(double x);\n");
    expect(lostUnits(modelOf("a.hpp", root))).toEqual(["[-]"]);
  } finally {
    rmSync(root, { recursive: true });
  }
});

describe("the examples", () => {
  it.each(examples)("%s passes the linter", (file) => {
    check(modelOf(file, SKILL));
  });

  it("are all named in SKILL.md", () => {
    const named = [...read("SKILL.md").matchAll(/`([\w-]+\.hpp)`/g)].map(([, name = ""]) => `examples/${name}`);
    expect(named.toSorted()).toEqual(examples);
  });
});

describe("the code in the text", () => {
  // Another way to write a block of C++ would not be checked.
  it("has only known kinds of blocks", () => {
    expect([...new Set(blocks.map(({ info }) => info))].toSorted()).toEqual(["cpp", "cpp example-file", "md"]);
    const fences = pages.flatMap((page) => read(page).match(/^\s*(?:`{3,}|~{3,})/gm) ?? []);
    expect(fences).toHaveLength(2 * blocks.length);
  });

  it.each(blocks.filter(({ info }) => info === "cpp"))("$name passes the linter", ({ text }) => {
    const root = mkdtempSync(join(tmpdir(), "varde-skill-"));
    try {
      writeFileSync(join(root, "block.hpp"), text);
      check(modelOf("block.hpp", root));
    } finally {
      rmSync(root, { recursive: true });
    }
  });

  it("shows the example file as it is", () => {
    expect(blocks.filter(({ info }) => info === "cpp example-file").map(({ text }) => text)).toEqual([read("examples/use.cpp")]);
  });

  it("names only files that exist", () => {
    const named = pages.flatMap((page) => [...read(page).matchAll(/`((?:references|examples)\/[\w.-]+)`/g)].map(([, path = ""]) => path));
    expect(named.length).toBeGreaterThan(0);
    for (const path of named) expect(existsSync(SKILL + path), path).toBe(true);
  });
});

it("explains every rule of the linter", () => {
  const spec = readFileSync(fileURLToPath(new URL("../../SPEC.md", import.meta.url)), "utf8");
  const rules = (text: string): string[] => [...text.matchAll(/^\| `([a-z-]+)` \|/gm)].map(([, rule = ""]) => rule).toSorted();
  const [, section = ""] = /### 10\.1 Lint rules\n([^]*?)\n### /.exec(spec) ?? [];
  expect(rules(read("references/lint-rules.md"))).toEqual(rules(section));
});
