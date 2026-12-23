import { describe, expect, it } from "vitest";
import { docs, model, symbol } from "../../../test/doxygen/hand-written.ts";
import type { Block, Documentation, Model } from "../model.ts";
import { findSnippet, fillSnippets } from "./snippets.ts";

describe("findSnippet", () => {
  it.each([
    ["a\n//! [x]\n  b\n    c\n//! [x]\nd\n", "x", "b\n  c"],
    ["//! [x]\r\nb\r\n//! [x]\r\n", "[x]", "b"],
    ["# [x]\nb = 1\n# [x]", "x", "b = 1"],
    ["<!-- [x] -->\n<b>\n<!-- [x] -->", "x", "<b>"],
    // Other marks are not part of the example.
    ["/// [x y]\na\n//! [z]\nb\n/// [x y]\n", "x y", "a\nb"],
    ["//! [x]\na\n//! [x]\nb\n", null, "a\nb"],
    ["int a[3];\n", null, "int a[3];"],
  ])("takes the region out of %j", (text, tag, expected) => {
    expect(findSnippet(text, tag)?.text).toBe(expected);
  });

  it.each([
    ["a\n//! [x]\nb\n//! [x]\n", "x", 3, 2],
    // Empty lines and other marks before the first line are not shown.
    ["//! [x]\n\n  //! [y]\n\n  b\n  //! [y]\n  c\n//! [x]\n", "x", 5, 2],
    ["//! [x]\n\n  //! [y]\n\n  b\n  //! [y]\n  c\n//! [x]\n", "y", 5, 2],
    ["\r\n\r\na\r\n", null, 3, 0],
    ["//! [x]\na\n//! [x]\n//! [x]\nb\n//! [x]\n", "x", 2, 4],
  ])("knows where the region of %j with the tag %s starts, and how many marks there are", (text, tag, line, marks) => {
    expect(findSnippet(text, tag)).toMatchObject({ line, marks });
  });

  it("needs both marks", () => {
    expect(findSnippet("a\n", "x")).toBeNull();
    expect(findSnippet("//! [x]\na\n", "x")).toBeNull();
  });
});

describe("fillSnippets", () => {
  const snippet = (file: string, tag: string | null = "x"): Block => ({ type: "snippet", file, tag, lang: "cpp", text: null });
  const read = (file: string): string | null => (file === "a.cpp" ? "//! [x]\none();\n//! [x]\n" : null);
  const withDocs = (value: Documentation): Model => {
    const requirement = { tokens: [], docs: value };
    return model([symbol({ kind: "concept", name: "C", docs: value, requirements: [requirement, { tokens: [], docs: null }] })]);
  };

  it("fills in every place, and leaves other blocks alone", () => {
    const rule: Block = { type: "rule" };
    const { symbols, problems } = fillSnippets(withDocs(docs({ body: [snippet("a.cpp"), rule] })), read, new Map());
    const filled = [{ ...snippet("a.cpp"), text: "one();" }, rule];
    expect(symbols["C"]?.docs?.body).toEqual(filled);
    expect(symbols["C"]?.requirements.map((item) => item.docs?.body)).toEqual([filled, undefined]);
    expect(problems).toEqual([]);
  });

  it("fills in the text of the main page, and comments about using declarations", () => {
    const value = docs({ body: [snippet("a.cpp")] });
    const using = { name: "x", access: "public" as const, isConstructor: false, signature: [], targets: [], docs: value, section: null, location: value.range };
    const before = { ...model([symbol({ kind: "class", name: "C", usings: [using] })]), mainPage: { title: "", docs: value } };
    const { symbols, mainPage } = fillSnippets(before, read, new Map());
    const filled = [{ ...snippet("a.cpp"), text: "one();" }];
    expect([symbols["C"]?.usings?.[0]?.docs?.body, mainPage?.docs?.body]).toEqual([filled, filled]);
  });

  it("reports what is missing, once for each comment", () => {
    const { problems } = fillSnippets(withDocs(docs({ body: [snippet("a.cpp", "y"), snippet("b.cpp")] })), read, new Map());
    expect(problems.map(({ rule, message, suggestion }) => [rule, message, suggestion])).toEqual([
      ["missing-snippet", "a.cpp has no region [y]", "Mark the region with two lines //! [tag]"],
      ["missing-snippet", "There is no example file b.cpp", "Correct the name, or add its folder to `examples`"],
    ]);
  });

  it("says which folder to add when the file exists, but may not be shown", () => {
    const { problems } = fillSnippets(withDocs(docs({ body: [snippet("../examples/a.cpp")] })), () => ({ outside: "../examples" }), new Map());
    expect(problems.map(({ message, suggestion }) => [message, suggestion])).toEqual([
      ["The example file ../examples/a.cpp exists, but its folder is not among `examples`", 'Add "../examples" to the option `examples`, as in examples: ["../examples"]'],
    ]);
  });

  it("reports a mark that is there more than twice, but shows the first region", () => {
    const twice = (): string => "//! [x]\none();\n//! [x]\n//! [x]\ntwo();\n//! [x]\n";
    const { symbols, problems } = fillSnippets(withDocs(docs({ body: [snippet("a.cpp", "[x]"), snippet("a.cpp", null)] })), twice, new Map());
    expect(symbols["C"]?.docs?.body).toMatchObject([{ text: "one();" }, { text: "one();\ntwo();" }]);
    expect(problems.map(({ rule, message, suggestion }) => [rule, message, suggestion])).toEqual([
      ["missing-snippet", "a.cpp has the mark [x] 4 times, and only the lines between the first two are shown", "Give each region a name of its own"],
    ]);
  });

  it("reports where the command stands, in the order of the headers", () => {
    const header = "\n/// A. @snippet a.cpp z\n/// \\snippet  a.cpp  [y (1)]\n/// @snippet b.cpp\n/// @snippet b.cppx\n";
    const range = { file: "a.hpp", start: 1, end: header.length, line: 2, column: 1, endLine: 5 };
    const written = withDocs(docs({ range, body: [snippet("a.cpp", "[y (1)]"), snippet("b.cpp", null), snippet("copied.cpp")] }));
    const { problems } = fillSnippets({ ...written, files: { "a.hpp": { path: "a.hpp", include: null, docs: null } } }, read, new Map([["a.hpp", header]]));
    expect(problems.map(({ message, line, column }) => [message, line, column])).toEqual([
      ["There is no example file copied.cpp", 2, 1], ["a.cpp has no region [[y (1)]]", 3, 5], ["There is no example file b.cpp", 4, 5],
    ]);
  });
});
