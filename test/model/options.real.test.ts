/** Problems with the options that only the headers show. They have no file. */
import { expect, it } from "vitest";
import type { VardeOptions } from "../../src/core/options.ts";
import { modelOf, readSource } from "../support/build.ts";
import { buildModel } from "../../src/core/build/build.ts";

const reported = (source: string, options: Partial<VardeOptions>): string[] =>
  modelOf(source, options).problems.filter(({ file }) => file === null).map(({ severity, message, suggestion }) => `${severity}: ${message}. ${suggestion}`);

it("names the namespaces that there are when one is missing", () => {
  const source = "namespace a { namespace b { int x; } namespace detail { int y; } namespace { int z; } }\nnamespace c { inline namespace v1 { int x; } }";
  expect(reported(source, { namespaces: ["nope"] })).toEqual(["error: There is no namespace nope in the headers. Correct `namespaces`: the headers have a, a::b and c"]);
  expect(reported(source, { namespaces: ["a", "c::v1"] })).toEqual([]);
  expect(reported("int x;", { namespaces: ["a"] })).toEqual(['error: There is no namespace a in the headers. Write "::" in `namespaces` for what is in no namespace']);
  const many = Array.from({ length: 12 }, (_, i) => `namespace n${i} { int x; }`).join("\n");
  expect(reported(many, { namespaces: ["a"] })).toEqual([expect.stringContaining("the headers have n0, n1, n2, n3, n4, n5, n6, n7 and 4 more")]);
});

it("reports a namespace without anything to document", () => {
  const source = "namespace a { namespace detail { int y; } }\nnamespace b { int x; }";
  expect(reported(source, { namespaces: ["a", "b"] })).toEqual(["warning: The namespace a has nothing to document. Correct `namespaces`, or `include` if what it has is hidden"]);
  expect(reported("/// About it.\nnamespace a {}", { namespaces: ["a"] })).toEqual([]);
  expect(reported("namespace b { int x; }", { namespaces: ["b"], include: { undocumented: false } })).toEqual([expect.stringContaining("The namespace b has nothing to document")]);
});

it("hides internal namespaces by their full name too", () => {
  const source = "namespace f { inline namespace v1 { namespace own { int a; } } namespace b { namespace own { int c; } } }";
  const hidden = (names: string[]): string[] => modelOf(source, { include: { internalNamespaces: names } }).suppressed.map(({ qualifiedName }) => qualifiedName);
  expect(hidden(["f::own"])).toEqual(["f::v1::own", "f::v1::own::a"]);
  expect(hidden(["f::b::own"])).toEqual(["f::b::own", "f::b::own::c"]);
  expect(hidden(["own"])).toHaveLength(4);
  expect(reported(source, { include: { internalNamespaces: ["detail", "f::nope"] } })).toEqual([
    "warning: There is no namespace f::nope in the headers. Correct `include.internalNamespaces`",
  ]);
});

it("reports families of groups that don't exist", () => {
  const source = "/// @defgroup one One\nnamespace f {\n/// Text.\n/// @ingroup one\nint x;\n}";
  expect(reported(source, { families: { groups: ["one", "two"] } })).toEqual(["warning: There is no group two in the headers. Correct `families.groups`, or define the group with @defgroup"]);
});

it("says what is wrong with patterns that match nothing", () => {
  const { program, options } = readSource("namespace f { int x; }");
  const missing = { ...program, diagnostics: [{ severity: "error" as const, message: "No files match x", suggestion: "Correct it", file: null, line: 0, column: 0 }] };
  expect(buildModel(missing, options).problems).toMatchObject([{ rule: "clang-error", suggestion: "Correct it" }]);
});

it("documents what is in a namespace that only another header opens", () => {
  const source = { "a.hpp": '#include "b.h"\n/// Goes.\nvoid g::go();\n', "b.h": "namespace g { void go(); }" };
  const model = modelOf(source, { namespaces: ["g"] });
  expect(Object.values(model.symbols).map(({ qualifiedName }) => qualifiedName)).toEqual(["g::go"]);
  expect(model.problems).toEqual([]);
  expect(modelOf(source, { namespaces: ["h"] }).problems.map(({ message }) => message)).toEqual(["There is no namespace h in the headers"]);
});

it("keeps the place of the page with the references free", () => {
  const pathsOf = (options: Partial<VardeOptions>): string[] => Object.keys(modelOf("namespace references { int x; }", { namespaces: ["references"], ...options }).pages);
  expect(pathsOf({})).toContain("references");
  expect(pathsOf({ comments: { bibliography: "a.bib" } })).toContain("references-namespace");
});
