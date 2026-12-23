import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { type Comment, type DocComment, positionAt, scanComments } from "./scan.ts";

const scan = (text: string): Comment[] => scanComments("a.hpp", text);
const docs = (text: string): DocComment[] => scan(text).filter((comment) => comment.kind === "doc");
/** The texts of the documentation comments. */
const texts = (text: string): string[] => docs(text).map((comment) => comment.text);

describe("what is a comment", () => {
  it.each([
    ["/// a", "///", false, " a"],
    ["//! a", "//!", false, " a"],
    ["/** a */", "/**", false, "a "],
    ["/*! a */", "/*!", false, "a "],
    ["int x; ///< a", "///", true, " a"],
    ["int x; //!< a", "//!", true, " a"],
    ["int x; /**< a */", "/**", true, "a "],
    ["int x; /*!< a */", "/*!", true, "a "],
    ["//@{", "//@", false, "@{"],
    ["/*@}*/", "/*@", false, "@}"],
    ["/*!*/", "/*!", false, ""],
    ["///", "///", false, ""],
  ])("reads the documentation in %s", (text, style, trailing, expected) => {
    expect(docs(text)).toMatchObject([{ style, trailing, text: expected.replace(/^ /, "") }]);
  });

  it.each([
    ["// a", "//"],
    ["//", "//"],
    ["//// a", "//"],
    ["//////////", "//"],
    ["// @{", "//"],
    ["//@note", "//"],
    ["/* a */", "/*"],
    ["/**/", "/*"],
    ["/***/", "/*"],
    ["/*** a */", "/*"],
    ["/********\n * a\n ********/", "/*"],
  ])("sees no documentation in %s", (text, style) => {
    expect(scan(text)).toMatchObject([{ kind: "ordinary", style, range: { start: 0, end: text.length } }]);
  });

  it.each([
    'auto a = "/// no";',
    'auto a = "\\"/// no";',
    'auto a = "one \\\n/// no";',
    'auto a = "one \\\r\n/// no";',
    'auto a = R"(" /// no\n/// no)";',
    'auto a = u8R"x(/// no)" /// no)x";',
    'auto a = LR"(/// no)";',
    'auto a = R"(/// never closed',
    "auto a = '/*'; auto b = '\\''; auto c = '\"';",
    "#include <sys//types.h>",
    "#  include  <a/*b>",
    'auto a = "never closed',
  ])("finds nothing in %s", (text) => {
    expect(scan(text)).toEqual([]);
  });

  it.each([
    "int a = 1'000'000; /// yes",
    "auto a = 0x1p-3'0 + .5'0e+1; /// yes",
    // `FOOR` is a macro, not the start of a raw string.
    'auto a = FOOR"(" ; /// yes',
    'auto a = R"too long a delimiter()"; /// yes',
    'auto a = L\'x\' + u8"y"_z; /// yes',
    'auto a = "never closed\n/// yes',
    "#error it's wrong\n/// yes",
    "a / b; /// yes",
    "auto größe = '\u00e9'; /// yes",
  ])("is not confused by %s", (text) => {
    expect(texts(text)).toEqual(["yes"]);
  });

  it("copes with a very long string and number", () => {
    expect(texts(`auto a = "${"a".repeat(1e7)}"; auto b = ${"1".repeat(1e7)}; /// yes`)).toEqual(["yes"]);
  });

  it("does not look for comments inside comments", () => {
    expect(scan("// a /* b\n/* /// c */ /** // d */")).toMatchObject([
      { kind: "ordinary", range: { start: 0, end: 9 } },
      { kind: "ordinary", range: { start: 10, end: 21 } },
      { kind: "doc", text: "// d " },
    ]);
  });

  it("goes on to the end of the file when a block comment is not closed", () => {
    expect(docs("/** a\nb")).toMatchObject([{ text: "a\nb", range: { start: 0, end: 7, line: 1, endLine: 2 } }]);
  });
});

// Checked with Doxygen 1.18.0, except where a test says otherwise.
describe("comments of several lines", () => {
  it.each([
    ["consecutive lines", "/// a\n/// b", ["a\nb"]],
    ["both line styles", "/// a\n//! b", ["a\nb"]],
    ["other indentation", "/// a\n    /// b", ["a\nb"]],
    ["a stray ///<", "/// a\n///< b\n/// c", ["a\nb\nc"]],
    ["a blank line between", "/// a\n\n/// b", ["a", "b"]],
    ["an ordinary comment between", "/// a\n// NOLINT\n/// b", ["a", "b"]],
    // Doxygen takes such a line as text.
    ["a line of slashes between", "/// a\n//////\n/// b", ["a", "b"]],
    ["blocks", "/** a */\n/** b */", ["a ", "b "]],
    ["a block and a line", "/** a */\n/// b\n/** c */", ["a ", "b", "c "]],
    ["a group marker", "/// a\n//@{\n/// b", ["a", "@{", "b"]],
    ["code between", "/// a\nint x;\n/// b", ["a", "b"]],
  ])("%s", (_, text, expected) => {
    expect(texts(text)).toEqual(expected);
  });

  it.each([
    ["right below", "int x; ///< a\n       ///< b", ["a\nb"]],
    ["right below, without <", "int x; ///< a\n       /// b", ["a\nb"]],
    ["one column further", "int x; ///< a\n        /// b", ["a\nb"]],
    ["one column before", "int x; ///< a\n      /// b", ["a", "b"]],
    ["two columns further", "int x; ///< a\n         /// b", ["a", "b"]],
    ["at the start of the line", "int x; ///< a\n/// b", ["a", "b"]],
    // Doxygen keeps these apart, but attaches both to `x`.
    ["not aligned, but also trailing", "int x; ///< a\n  ///< b", ["a\nb"]],
    ["the next declaration's", "int x; ///< a\nint y; ///< b", ["a", "b"]],
    ["on its own line", "int x;\n///< a\n/// b", ["a\nb"]],
    ["after code, for the next declaration", "int x; /// a\n       /// b\n/// c", ["a\nb", "c"]],
    ["in the first line of the file", "x;/// a\n/// b", ["a", "b"]],
  ])("trailing: %s", (_, text, expected) => {
    expect(texts(text)).toEqual(expected);
  });

  it("goes on after a backslash", () => {
    expect(texts("/// a \\\n b\\\r\n c\nint x;")).toEqual(["a  b c"]);
    expect(scan("// a \\\n/// b\n/// c")).toMatchObject([{ kind: "ordinary", range: { end: 12 } }, { text: "c" }]);
  });

  it("takes a backslash before another /// as text", () => {
    expect(texts("/// x \\\\\n/// y\n/// z \\")).toEqual(["x \\\\\ny\nz \\"]);
  });
});

describe("decoration", () => {
  it.each([
    ["shared indentation", "///   a\n///     b\n///\n///   c", "a\n  b\n\nc"],
    ["shared tabs", "///\ta\n///\t b", "a\n b"],
    ["tabs and spaces", "///\ta\n///  b", "\ta\n  b"],
    ["blank lines with spaces", "///   a\n/// \n///   b", "a\n\nb"],
    ["Windows line ends", "/// a\r\n/// b\r\n", "a\nb"],
    ["Windows line ends in a block", "/**\r\n * a\r\n * b\r\n */", "\na\nb\n"],
    ["stars", "/**\n * a\n *   b\n *\n * c\n */", "\na\n  b\n\nc\n"],
    ["text in the first line", "/** a\n * b\n *  - c */", "a\nb\n - c "],
    ["no stars", "/** a\n    b\n      c\n*/", "a\nb\n  c\n"],
    // Doxygen removes the stars, and with them the list.
    ["a list without stars at the line starts", "/** a\n\n  * b\n  * c\n*/", "a\n\n* b\n* c\n"],
    ["bold text without stars at the line starts", "/**\n  **a** b\n  c\n*/", "\n**a** b\nc\n"],
    ["bold text after a star", "/**\n * **a** b\n */", "\n**a** b\n"],
    ["double stars", "/**\n ** a\n ** b\n */", "\na\nb\n"],
    ["a star without a space", "/**\n *a\n *b\n */", "\na\nb\n"],
    ["a line that lacks its star", "/**\n * a\n   b\n     c\n * d\n */", "\na\nb\n  c\nd\n"],
    ["more stars at the end", "/** a **/", "a "],
    ["more stars in the last line", "/**\n * a\n **/", "\na\n"],
    ["bold text at the end", "/** **a***/", "**a**"],
  ])("%s", (_, text, expected) => {
    expect(texts(text)).toEqual([expected]);
  });
});

describe("places", () => {
  it("gives the range and the code around each comment", () => {
    const text = "int a; ///< A\n/* note */\n/// B\n/// b\nint b;\n// end";
    expect(scan(text)).toMatchObject([
      { range: { file: "a.hpp", start: 7, end: 13, line: 1, column: 8, endLine: 1 }, codeBefore: 6, codeAfter: 37 },
      { range: { start: 14, end: 24, line: 2, column: 1, endLine: 2 }, codeBefore: 6, codeAfter: 37 },
      { range: { start: 25, end: 36, line: 3, column: 1, endLine: 4 }, codeBefore: 6, codeAfter: 37 },
      { range: { start: 44, end: 50, line: 6, column: 1, endLine: 6 }, codeBefore: 43, codeAfter: null },
    ]);
    expect(scan("/// a")).toMatchObject([{ codeBefore: null, codeAfter: null }]);
  });

  it("finds each character of the text in the file", () => {
    const [comment] = docs("  /**\r\n   * ab\r\n   *\r\n   *  c\r\n   */") as [DocComment];
    expect(comment.text).toBe("\nab\n\n c\n");
    expect(positionAt(comment, 0)).toEqual({ offset: 5, line: 1, column: 6 });
    expect(positionAt(comment, comment.text.indexOf("b"))).toEqual({ offset: 13, line: 2, column: 7 });
    expect(positionAt(comment, comment.text.indexOf("c"))).toEqual({ offset: 28, line: 4, column: 7 });
    // The end of the line with `ab`, and the end of the text.
    expect(positionAt(comment, 3)).toEqual({ offset: 14, line: 2, column: 8 });
    expect(positionAt(comment, comment.text.length)).toEqual({ offset: 34, line: 5, column: 4 });
  });

  it("finds characters after a backslash", () => {
    const [comment] = docs("/// a\\\nbc") as [DocComment];
    expect(comment.text).toBe("abc");
    expect(positionAt(comment, 2)).toEqual({ offset: 8, line: 2, column: 2 });
  });
});

describe("any text", () => {
  /** Pieces that mean something to the scanner, so that random texts reach the difficult cases. */
  const source = fc
    .array(
      fc.oneof(
        fc.constantFrom("///", "//!", "//", "/**", "/*!", "/*", "*/", "<", "*", " * ", "\n", "\r\n", "\\\n", "\t", "  "),
        fc.constantFrom('"', "'", 'R"(', ')"', "1'0", "int a;", "@{", "@note", "#include <a//b>", "é𝑎"),
        fc.string({ unit: "binary", maxLength: 5 }),
      ),
      { maxLength: 30 },
    )
    .map((parts) => parts.join(""));

  it("maps every character of a comment back to the same character in the file", async () => {
    await fc.assert(
      fc.property(source, (text) => {
        for (const comment of docs(text)) {
          const { range } = comment;
          for (let at = 0; at <= comment.text.length; at++) {
            const { offset, line, column } = positionAt(comment, at);
            expect(offset).toBeGreaterThan(range.start);
            expect(offset).toBeLessThanOrEqual(range.end);
            const before = text.slice(0, offset).split("\n");
            expect([line, column]).toEqual([before.length, (before.at(-1) as string).length + 1]);
            if (at < comment.text.length && comment.text[at] !== "\n") expect(text[offset]).toBe(comment.text[at]);
          }
        }
      }),
      { numRuns: 1000 },
    );
  });

  it("gives comments in order, without overlap and with the code around them", async () => {
    await fc.assert(
      fc.property(source, (text) => {
        let end = 0;
        for (const { range, codeBefore, codeAfter } of scan(text)) {
          expect(range.start).toBeGreaterThanOrEqual(end);
          expect(text.startsWith("/", range.start)).toBe(true);
          expect(codeBefore ?? 0).toBeLessThanOrEqual(range.start);
          expect(codeAfter ?? text.length).toBeGreaterThanOrEqual(range.end);
          ({ end } = range);
        }
      }),
      { numRuns: 1000 },
    );
  });
});
