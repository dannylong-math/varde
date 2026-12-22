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
});
