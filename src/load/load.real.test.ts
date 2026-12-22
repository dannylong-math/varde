import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { parseOptions, type VardeOptions } from "../core/options.ts";
import type { Block, Model } from "../core/model.ts";
import { loadModel, loadProject } from "./load.ts";

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "varde-load-"));
  for (const folder of ["include", "site", "examples"]) mkdirSync(join(root, folder));
  writeFileSync(join(root, "examples/use.cpp"), "int before;\n//! [use]\nf::one();\n//! [use]\nint after;\n");
  writeFileSync(join(root, "include/a.hpp"), "namespace f {\n/// One.\n///\n/// @snippet use.cpp use\nvoid one();\n}\n");
});
afterEach(() => rmSync(root, { recursive: true }));

const load = (changes: Partial<VardeOptions> = {}): Model =>
  loadModel(parseOptions({ headers: ["../include/*.hpp"], namespaces: ["f"], ...changes }), join(root, "site"));

const snippets = (model: Model): Block[] => Object.values(model.symbols).flatMap(({ docs }) => docs?.body ?? []);

it("fills in snippets from the example folders", () => {
  const model = load({ examples: ["../examples"] });
  expect(snippets(model)).toMatchObject([{ type: "snippet", file: "use.cpp", text: "f::one();" }]);
  expect(model.problems).toEqual([]);
});

it("reports a snippet that it can't find, once", () => {
  const model = load();
  expect(snippets(model)).toMatchObject([{ type: "snippet", text: null }]);
  expect(model.problems).toMatchObject([{ rule: "missing-snippet", file: "../include/a.hpp", line: 4, column: 5, message: "There is no example file use.cpp" }]);
});

it("says when only the option is missing", () => {
  writeFileSync(join(root, "include/a.hpp"), "namespace f {\n/// One.\n///\n/// @snippet ../examples/use.cpp use\nvoid one();\n}\n");
  expect(load().problems).toMatchObject([{ rule: "missing-snippet", suggestion: 'Add "../examples" to the option `examples`, as in examples: ["../examples"]' }]);
  expect(load({ examples: ["../examples"] }).problems).toEqual([]);
});

it("does not take a folder for an example file", () => {
  mkdirSync(join(root, "site/use.cpp"));
  expect(snippets(load({ examples: ["../examples"] }))).toMatchObject([{ text: "f::one();" }]);
});

it("names the files that decide about the model, also those that are missing", () => {
  writeFileSync(join(root, "include/a.hpp"), '#include "b.hpp"\n#include "none.hpp"\nnamespace f {\n/// One.\n///\n/// @snippet use.cpp use\nvoid one();\n}\n');
  writeFileSync(join(root, "include/b.hpp"), "#include <stddef.h>\n");
  const { inputs } = loadProject(parseOptions({ headers: ["../include/a.hpp"], namespaces: ["f"], examples: ["../examples"], compile: { includes: ["../examples"] } }), join(root, "site"));
  const own = inputs.filter((path) => path.startsWith(root)).map((path) => path.slice(root.length + 1));
  expect(own).toEqual(["examples/none.hpp", "include/a.hpp", "include/b.hpp", "include/none.hpp", "site/use.cpp", "examples/use.cpp"]);
  // Not what the system's headers include in turn.
  expect(inputs.filter((path) => !path.startsWith(root))).toEqual([expect.stringMatching(/stddef\.h$/)]);
});
