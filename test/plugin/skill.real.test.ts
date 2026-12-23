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

/** Reads a header from a string. */
function withHeader<T>(text: string, use: (model: Model) => T): T {
  const root = mkdtempSync(join(tmpdir(), "varde-skill-"));
  try {
    writeFileSync(join(root, "block.hpp"), text);
    return use(modelOf("block.hpp", root));
  } finally {
    rmSync(root, { recursive: true });
  }
}

it("notices a unit in the wrong place", () => {
  expect(withHeader("/// Goes.\n/// @param x Fractions [-]. Held constant.\nvoid go(double x);\n", lostUnits)).toEqual(["[-]"]);
});

describe("what the text says about surprising behaviour", () => {
  const rulesOf = (text: string): string[] => withHeader(text, ({ problems }) => problems.map(({ rule }) => rule));

  it("is true for units of variables: they end the first paragraph", () => {
    expect(withHeader("/// Size.\n///\n/// More [m].\nextern int a;\n/// Size [m].\n///\n/// More.\nextern int b;\n", lostUnits)).toEqual(["[m]"]);
  });

  it("is true for the mistakes in units that the linter doesn't see", () => {
    expect(rulesOf("/// Size [m3].\nextern int a;\n/// Size [per K].\nextern int b;\n/// Size [none].\nextern int c;\n/// Size [ppm].\nextern int d;\n")).toEqual([]);
  });

  it("is true for private members: they are shown by default, and the linter doesn't ask for them", () => {
    const [text, id] = ["/// C.\nclass C {\n  int x;\n};\n", "C::x"];
    withHeader(text, ({ problems, symbols }) => {
      expect(problems).toEqual([]);
      expect(Object.values(symbols).map(({ qualifiedName }) => qualifiedName)).toContain(id);
    });
  });

  it("is true for @see: a name must exist, and an address or a few words need not", () => {
    expect(rulesOf("/// A.\n/// @see nowhere\nvoid f();\n")).toEqual(["unresolved-link"]);
    expect(rulesOf("/// A.\n/// @see https://example.org\n/// @see the other one\nvoid f();\n")).toEqual([]);
  });

  it("is true for align* and for comments of using declarations", () => {
    expect(rulesOf("/// A.\n///\n/// \\f{align*}{ a &= b \\\\ c &= d \\f}\nvoid f();\n")).toEqual([]);
    expect(rulesOf("/// A.\nstruct A {\n  /// X.\n  int x;\n};\n/// B.\nstruct B : A {\n  /// Shown.\n  using A::x;\n};\n")).toEqual(["unhandled-declaration", "unhandled-declaration"]);
  });

  it("is true for @copydoc of a name with overloads", () => {
    const overloads = "/// A.\nvoid f(int);\n/// B.\nvoid f(char);\n";
    expect(rulesOf(`${overloads}/// @copydoc f\nvoid g();\n`)).toEqual(["unresolved-link"]);
    expect(rulesOf(`${overloads}/// @copydoc f(int)\nvoid g();\n`)).toEqual([]);
  });

  it("is true for groups in an @name block: a topic is fine, a family is not", () => {
    const block = (group: string) => `/// @defgroup topic T\n/// @defgroup family F\n/// @ingroup topic\n\n/// @name N\n/// @{\n\n/// A.\n/// @ingroup ${group}\nvoid f();\n/// @}\n`;
    expect(rulesOf(block("topic"))).toEqual([]);
    expect(rulesOf(block("family"))).toEqual(["family-conflict"]);
  });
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
    withHeader(text, check);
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
