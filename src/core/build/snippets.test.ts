import { describe, expect, it } from "vitest";
import { docs, model, symbol } from "../../../test/doxygen/hand-written.ts";
import type { Block, Documentation, Model } from "../model.ts";
import { extractSnippet, fillSnippets } from "./snippets.ts";

describe("extractSnippet", () => {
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
    expect(extractSnippet(text, tag)).toBe(expected);
  });

  it("needs both marks", () => {
    expect(extractSnippet("a\n", "x")).toBeNull();
    expect(extractSnippet("//! [x]\na\n", "x")).toBeNull();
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
    const { symbols, problems } = fillSnippets(withDocs(docs({ body: [snippet("a.cpp"), rule] })), read);
    const filled = [{ ...snippet("a.cpp"), text: "one();" }, rule];
    expect(symbols["C"]?.docs?.body).toEqual(filled);
    expect(symbols["C"]?.requirements.map((item) => item.docs?.body)).toEqual([filled, undefined]);
    expect(problems).toEqual([]);
  });

  it("reports what is missing, once for each comment", () => {
    const { problems } = fillSnippets(withDocs(docs({ body: [snippet("a.cpp", "y"), snippet("b.cpp")] })), read);
    expect(problems.map(({ rule, message, suggestion }) => [rule, message, suggestion])).toEqual([
      ["missing-snippet", "a.cpp has no region [y]", "Mark the region with two lines //! [tag]"],
      ["missing-snippet", "There is no example file b.cpp", "Correct the name, or add its folder to `examples`"],
    ]);
  });

  it("reports where the command stands, in the order of the headers", () => {
    const header = "\n/// A. @snippet a.cpp z\n/// \\snippet  a.cpp  [y (1)]\n/// @snippet b.cpp\n/// @snippet b.cppx\n";
    const readBoth = (file: string): string | null => (file === "a.hpp" ? header : read(file));
    const range = { file: "a.hpp", start: 1, end: header.length, line: 2, column: 1, endLine: 5 };
    const written = withDocs(docs({ range, body: [snippet("a.cpp", "[y (1)]"), snippet("b.cpp", null), snippet("copied.cpp")] }));
    const { problems } = fillSnippets({ ...written, files: { "a.hpp": { path: "a.hpp", docs: null } } }, readBoth);
    expect(problems.map(({ message, line, column }) => [message, line, column])).toEqual([
      ["There is no example file copied.cpp", 2, 1], ["a.cpp has no region [[y (1)]]", 3, 5], ["There is no example file b.cpp", 4, 5],
    ]);
  });
});
