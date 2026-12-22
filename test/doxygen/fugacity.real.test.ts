/** The figures of SPEC.md section 11.8 that Doxygen can supply, and a few counted in the headers' text. */
import { readFileSync } from "node:fs";
import { beforeAll, expect, it } from "vitest";
import { findFiles } from "../../src/clang/compile.ts";
import { fugacity } from "../support/tools.ts";
import type { Comparable, ComparableDocs, ComparableSymbol } from "./comparable.ts";
import { isCallable } from "./comparable.ts";
import { compare } from "./compare.ts";
import { convert } from "./convert.ts";
import { runDoxygen } from "./run.ts";

let result: Comparable;
let headers: string[];
let docs: ComparableDocs[];
/** Without `fugacity::detail` and the declarations for Enzyme, which are in the global scope. */
let free: ComparableSymbol[];

beforeAll(() => {
  const root = fugacity();
  headers = findFiles(["include/**/*.hpp"], root);
  const { xml } = runDoxygen({
    root, headers, docFiles: ["docs/api-groups.dox"], includes: ["include"], defines: ["FUGACITY_DOCUMENTATION"],
  });
  result = convert(xml);
  docs = result.symbols.flatMap((symbol) => symbol.docs ?? []);
  free = result.symbols.filter(({ kind, name }) => kind === "function" && /^fugacity::(?!detail::)/.test(name));
});

const count = (kind: string): number => result.symbols.filter((symbol) => symbol.kind === kind).length;
const total = (numbers: number[]): number => numbers.reduce((sum, number) => sum + number, 0);

it("has 17 classes and structs, 3 concepts and 3 groups", () => {
  expect([count("class"), count("struct"), count("concept")]).toEqual([11, 6, 3]);
  expect(result.groups.map(({ id, title, parents }) => [id, title, parents])).toEqual([
    ["core", "Core API", []],
    ["ideal-models", "Ideal-gas models", []],
    ["residual-models", "Residual models", []],
  ]);
});

it("has 94 free functions with 49 names", () => {
  expect(free).toHaveLength(94);
  expect(new Set(free.map(({ name }) => name)).size).toBe(49);
});

it("has the 182 concept constraints on function templates, and links none", () => {
  const constrained = free.flatMap(({ templateParams }) => templateParams)
    .filter(({ introducer }) => ["EquationOfState", "IdealEoS", "ResidualEoS"].includes(introducer));
  expect(constrained).toHaveLength(182);
  expect(constrained.filter(({ concept }) => concept !== null)).toEqual([]);
});

it("has 273 parameter descriptions on documented functions", () => {
  const functions = result.symbols.filter(({ kind }) => isCallable(kind) && kind !== "macro");
  expect(total(functions.map((symbol) => symbol.docs?.params.length ?? 0))).toBe(273);
});

it("has every command that is in the headers", () => {
  const comments = headers.flatMap((header) =>
    readFileSync(header, "utf8").split("\n").filter((line) => /^\s*\/\/\/|\/\/\/</.test(line))).join("\n");
  const written = (command: RegExp): number => comments.match(command)?.length ?? 0;
  // Two of the 275 belong to macros.
  expect(total(docs.map(({ params }) => params.length))).toBe(written(/\\param\b/g));
  expect(total(docs.map(({ tparams }) => tparams.length))).toBe(written(/\\tparam\b/g));
  expect(docs.filter(({ returns }) => returns !== null)).toHaveLength(written(/\\return\b/g));
  expect(docs.flatMap(({ notes }) => notes).filter(({ kind }) => kind === "pre")).toHaveLength(written(/\\pre\b/g));
  expect(docs.flatMap(({ notes }) => notes).filter(({ kind }) => kind !== "pre")).toEqual([]);
  const { formulas, code } = everything(docs);
  expect(formulas.filter((formula) => formula.startsWith("$"))).toHaveLength(written(/\\f\$/g) / 2);
  expect(formulas.filter((formula) => !formula.startsWith("$"))).toHaveLength(written(/\\f\[/g));
  // The other one opens `fugacity.hpp`, in a comment that belongs to no declaration.
  expect(code).toHaveLength(written(/\\code\b/g) - 1);
});

it("agrees with itself", () => {
  expect(compare(result, result)).toEqual([]);
});

function everything(all: ComparableDocs[]): { formulas: string[]; code: unknown[] } {
  const texts = all.flatMap(({ brief, body, returns, params, tparams, retvals, throws, notes }) => [
    brief, body, ...(returns ? [returns] : []),
    ...[...params, ...tparams, ...retvals, ...throws, ...notes].map(({ description }) => description),
  ]);
  return { formulas: texts.flatMap(({ formulas }) => formulas), code: texts.flatMap(({ code }) => code) };
}
