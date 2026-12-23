/** A bad header for each rule of SPEC.md section 10.1, and a good one. People worked out the places by reading the headers. */
import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { RuleName } from "../../src/core/model.ts";
import { parseOptions, type VardeOptions } from "../../src/core/options.ts";
import { loadModel } from "../../src/load/load.ts";

const ROOT = fileURLToPath(new URL(".", import.meta.url));

/** Line, column and message, in order. No header can cause `invariant`, and the last two are about the site. */
const BAD: Record<Exclude<RuleName, "invariant" | "low-contrast" | "missing-source">, [number, number, string][]> = {
  "unresolved-link": [[4, 23, "nowhere matches nothing"], [8, 5, "There is no group missing"]],
  "param-mismatch": [
    [5, 12, "f::heat has no parameter temprature"],
    [11, 12, "temperature is also described in line 9 of bad/param-mismatch.hpp, and only that is shown"],
  ],
  "param-missing": [[4, 5, "The comment of f::add does not describe the parameter b and the return value"]],
  "family-first-member": [[7, 5, "Doxygen adds this comment to the group, because no blank line separates it from @{"]],
  "group-unbalanced": [[4, 5, "@} without @{"], [7, 5, "@{ without @}"]],
  "family-conflict": [
    [13, 1, "f::pressure is in two families, @name Pressure and @ingroup heat. The first one is used"],
    [23, 1, "This overload of f::warm is shown in the family @ingroup heat, as another one is in it"],
  ],
  "unit-suspect": [[5, 28, "[J/molK] looks like a unit, but is not one"]],
  "math-invalid": [[4, 13, "KaTeX can't read this formula: Unexpected end of input in a macro argument, expected '}'"]],
  "unknown-command": [[6, 5, "Unknown command @frobnicate"], [6, 26, "Unknown command \\breif"]],
  "malformed-command": [[5, 5, "@param needs the name of a parameter"], [9, 5, "@code needs an @endcode"]],
  "orphan-comment": [[6, 5, "No declaration that can be documented follows this comment"]],
  undocumented: [[4, 1, "f::go has no documentation"], [8, 3, "f::Box::size has no documentation"]],
  "clang-error": [[5, 8, "unknown type name 'Missing'"]],
  "skipped-code": [[5, 7, "The preprocessor skips lines 5 to 6, which contain a documentation comment, because of #ifdef F_EXTRA"]],
  "missing-snippet": [[6, 5, "use.cpp has no region [nothing]"], [7, 5, "There is no example file lost.cpp"]],
  "missing-image": [[6, 5, "There is no picture lost.png"], [7, 5, "notes.txt can't be shown: browsers don't show such files"]],
  "left-out": [[6, 5, "What is between @dot and @enddot is not shown"]],
  // For the whole, and for each of the names.
  "unhandled-declaration": [6, 7, 12].map((column) => [12, column, "This declaration is not documented, because varde does not know the kind UnexposedDecl"]),
};

const lint = (header: string, changes: Partial<VardeOptions> = {}) =>
  loadModel(parseOptions({ headers: [header], namespaces: ["f"], examples: ["examples"], ...changes }), ROOT).problems;

describe("bad headers", () => {
  it.each(Object.entries(BAD))("break %s in the expected places, and no other rule", (rule, places) => {
    const problems = lint(`bad/${rule}.hpp`, { lint: { undocumented: rule === "undocumented" } });
    expect(problems.map(({ rule: found, file, line, column, message }) => [found, file, line, column, message]))
      .toEqual(places.map((place) => [rule, `bad/${rule}.hpp`, ...place]));
    for (const { suggestion } of problems) expect(suggestion).toMatch(/\w/);
  });

  it("are all used", () => {
    expect(readdirSync(`${ROOT}bad`).toSorted()).toEqual(Object.keys(BAD).map((rule) => `${rule}.hpp`).toSorted());
  });
});

it("finds nothing in the good header, also with every rule on", () => {
  expect(lint("good/good.hpp", { lint: { undocumented: true } })).toEqual([]);
});
