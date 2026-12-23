/** The figures of SPEC.md section 11.8 that are about the model. */
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import type { Model, Page, PageKind, Symbol } from "../../src/core/model.ts";
import { FAMILIES } from "../support/fugacity.ts";
import { fugacityModels, REVIEW, review } from "./review.ts";

let plain: Model;
let tagged: Model;

beforeAll(() => {
  ({ plain, tagged } = fugacityModels());
});

const symbols = (model: Model, ...kinds: string[]): Symbol[] => Object.values(model.symbols).filter(({ kind }) => kinds.includes(kind));
const pages = (model: Model, kind: PageKind): Page[] => Object.values(model.pages).filter((page) => page.kind === kind);
const names = (model: Model, page: Page): string[] =>
  [...new Set(page.sections.flatMap((section) => section.symbols).map((id) => (model.symbols[id] as Symbol).name))];

describe("the pinned headers", () => {
  it("have 11 classes, 6 structs, 3 concepts and 3 topics", () => {
    expect(["class", "struct", "concept"].map((kind) => symbols(plain, kind).length)).toEqual([11, 6, 3]);
    expect(pages(plain, "topic").map(({ path, title }) => [path, title])).toEqual([
      ["topics/core", "Core API"], ["topics/ideal-models", "Ideal-gas models"], ["topics/residual-models", "Residual models"],
    ]);
  });

  it("have 94 free functions with 49 names, on one page each", () => {
    const functions = symbols(plain, "function");
    expect(functions).toHaveLength(94);
    expect(new Set(functions.map(({ name }) => name)).size).toBe(49);
    expect(pages(plain, "function")).toHaveLength(49);
    expect(pages(plain, "family")).toEqual([]);
  });

  it("link all 182 constraints on function templates to the page of the concept", () => {
    const targets = symbols(plain, "function").flatMap(({ templateParams }) => templateParams.flatMap(({ introducer }) =>
      introducer.flatMap((token) => (token.kind === "symbol" ? [plain.placements[token.target]?.page] : []))));
    expect(targets.filter((page) => page === "fugacity/IdealEoS")).toHaveLength(91);
    expect(targets.filter((page) => page === "fugacity/ResidualEoS")).toHaveLength(91);
    expect(targets).toHaveLength(182);
  });

  it("have 273 descriptions of parameters", () => {
    const documented = Object.values(plain.symbols).filter(({ kind }) => kind !== "macro");
    expect(documented.reduce((sum, { docs }) => sum + (docs?.params.length ?? 0), 0)).toBe(273);
  });

  it("show nothing from `detail` or Enzyme, and give no errors", () => {
    const shown = JSON.stringify({ ...plain, suppressed: [], problems: [] });
    // Text may still mention them. Names of symbols and links may not.
    expect(Object.values(plain.symbols).filter(({ qualifiedName }) => /detail|enzyme/i.test(qualifiedName))).toEqual([]);
    for (const { id } of plain.suppressed) expect(shown).not.toContain(JSON.stringify(id));
    expect(plain.suppressed.map(({ rule }) => rule)).toContain("internal-namespace");
    expect(plain.problems.filter(({ severity }) => severity === "error")).toEqual([]);
  });

  it("have only these problems", () => {
    expect(plain.problems.map(({ rule, file, line }) => `${rule} ${file ?? ""}:${line}`)).toEqual([
      "param-missing include/fugacity/core/eos_pair.hpp:57",
      "param-missing include/fugacity/core/eos_pair.hpp:60",
    ]);
  });

  it("have 15 files with a comment about the file, although none says `@file`", () => {
    const opened = Object.values(plain.files).filter(({ docs }) => docs !== null);
    expect(opened).toHaveLength(15);
    expect(plain.symbols[plain.pages["fugacity"]?.symbol ?? ""]?.docs).toBeNull();
    expect(opened.map(({ docs }) => docs?.brief[0])).toEqual(expect.arrayContaining([
      { type: "text", text: "Include the complete public API." }, { type: "text", text: "Equation-of-state model concepts." },
    ]));
  });
});

describe("the marked copy", () => {
  it("has 11 families with 4 function names and 8 overloads each", () => {
    const families = pages(tagged, "family");
    expect(families.map(({ title }) => title)).toEqual(Object.values(FAMILIES));
    expect(families.map((page) => names(tagged, page))).toEqual(
      Object.keys(FAMILIES).map((base) => ["", "_dT", "_dc", "_dx"].map((suffix) => `calc_${base}${suffix}`)));
    expect(families.map(({ sections }) => sections.flatMap((section) => section.symbols).length)).toEqual(families.map(() => 8));
  });

  it("has a page for each of the 5 other names", () => {
    expect(pages(tagged, "function").map(({ path }) => path)).toEqual([
      "fugacity/calc_chemical_potential", "fugacity/calc_log_fugacity_coeff", "fugacity/calc_fugacity",
      "fugacity/eval_polynomial", "fugacity/xlnx",
    ]);
  });

  it("has the same symbols and problems as the original", () => {
    expect(Object.keys(tagged.symbols)).toEqual(Object.keys(plain.symbols));
    expect(tagged.problems.map(({ rule, message }) => [rule, message])).toEqual(plain.problems.map(({ rule, message }) => [rule, message]));
  });
});

it("is described in docs/review/checkpoint-2.md. Run `node test/model/review.ts` after checking what changed", () => {
  expect(readFileSync(REVIEW, "utf8")).toBe(review({ plain, tagged }));
});
