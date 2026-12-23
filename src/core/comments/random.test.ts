/** Random texts: nothing crashes the parser, no words are lost, and all places are inside the comment. */
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { type CommentEntry, parseComment, type ParsedComment, type ParseOptions } from "./parse.ts";
import { type DocComment, positionAt, scanComments } from "./scan.ts";
import { processorTime } from "../../../test/support/time.ts";

/** Pieces that mean something to the parser or to Markdown. */
const piece = fc.oneof(
  { weight: 4, arbitrary: fc.constantFrom("word", "a::b", "f(int)", "x", "K", "1.", "calc_pressure_dT", "é𝑎") },
  { weight: 3, arbitrary: fc.constantFrom(" ", "\n", "\n\n", "\n    ", "\n- ", "\n1. ", "\n> ", "\n# ", "\n|a|b|\n|-|-|\n|", "|", "\t", "  \n") },
  {
    weight: 4,
    arbitrary: fc.constantFrom(
      "@brief ", "@details ", "\\param x ", "@param[in,out] a, b ", "@tparam T ", "@return ", "@retval 0 ", "@throws E ", "@pre ", "@note ",
      "@par Title\n", "@par ", "@see ", "@deprecated ", "@defgroup g Title\n", "@addtogroup g\n", "@ingroup g h\n", "@name Name\n", "@{", "@}", "@file\n",
      "@namespace n\n", "@internal", "@copydoc f", "@copydetails ", "@anchor l", "@ref a::b \"label\"", "@ref ", "@c ", "@p ", "@code", "@code{.py}\n",
      "@em ", "@b ", "@li ", "\\n ", "@cite ", "@relates ", "@image html a.png \"C\" width=10\n", "@image html ", "@author ", "@sa ",
      // Aliases, if the options have them.
      "@one ", "@two{a,b}", "@two{", "@block{", "@twice ", ",",
      "@endcode", "@verbatim\n", "@endverbatim", "@snippet a.cpp tag\n", "\\f$", "\\f[", "\\f]", "\\f{align}{", "\\f}", "@unknown", "@@", "\\\\", "@",
    ),
  },
  { weight: 3, arbitrary: fc.constantFrom("*", "**", "_", "`", "``", "\n```\n", "\n~~~", "[", "]", "[K]", "[J/molK].", "(", ")", "](u)", "![", "<b>", "<!--", "-->", "[a]: b", "~", "\\", "&amp;", "---", "===", ":", ".") },
  {
    weight: 3,
    arbitrary: fc.constantFrom(
      "</b>", "<i>", "</i>", "<sub>", "</sub>", "<a href=\"u\">", "<a name=l>", "</a>", "<span class=\"c\">", "</span>", "<code>", "</code>", "<pre>", "</pre>", "<T>", "<dim, T>",
      "<ul>", "</ul>", "<ol start=2>", "</ol>", "<li>", "</li>", "<dl>", "</dl>", "<dt>", "<dd>", "<table>", "</table>", "<caption>", "</caption>", "<tr>", "</tr>", "<td>",
      "<td colspan=2 align=right>", "</td>", "<th>", "</th>", "<h2>", "</h2>", "<p>", "</p>", "<br/>", "<hr>", "<img src=\"u\" alt=\"v\">", "<blockquote>", "</blockquote>",
      "<div>", "</div>", "&lt;", "$", "$$", "\\$",
    ),
  },
  { weight: 1, arbitrary: fc.string({ unit: "binary", maxLength: 4 }) },
);
/** What is not shown to readers, so that words get lost there. */
const leftOut = fc.constantFrom("@htmlonly ", "@endhtmlonly ", "@dot\n", "@enddot\n", "@dotfile a.dot\n", "@image latex a.eps\n", "<style>", "</style>", "<script>", "</script>");
const text = fc.array(fc.oneof({ weight: 20, arbitrary: piece }, { weight: 1, arbitrary: leftOut }), { maxLength: 40 }).map((parts) => parts.join("").replaceAll("*/", "* /"));

/** The text as a comment in each style. */
const styles: ((text: string) => string)[] = [
  (text) => text.split("\n").map((line) => `  /// ${line}`).join("\n"),
  (text) => `/**\n${text.split("\n").map((line) => ` * ${line}`).join("\n")}\n */`,
  (text) => `/*! ${text} */`,
];
const OPTIONS: ParseOptions = { units: { enabled: true, extraSymbols: [] } };
const MORE: ParseOptions = {
  ...OPTIONS,
  comments: { dollars: true, aliases: { one: "@note One <b>note</b>.", two: "\\1 and @c \\2", block: "@code\n\\1\n@endcode", twice: "@one @one @twice" } },
};

function parse(source: string, options = OPTIONS): ParsedComment[] {
  return scanComments("a.hpp", source)
    .filter((comment): comment is DocComment => comment.kind === "doc")
    .map((comment) => parseComment(comment, options));
}

/** All texts and names in a value, in any order. */
function strings(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (value === null || typeof value !== "object") return [];
  return Object.values(value).flatMap(strings);
}

describe("any comment", () => {
  it("is read without a crash, and gives places inside the comment", async () => {
    await fc.assert(
      fc.property(text, fc.constantFrom(...styles), fc.constantFrom(OPTIONS, MORE), (content, style, options) => {
        const source = style(content);
        for (const { comment, entries, problems } of parse(source, options)) {
          const { range } = comment;
          const places = [
            ...problems,
            ...entries.flatMap((entry): { line: number; column: number }[] =>
              entry.type === "docs" ? [entry.range, ...entry.groups, ...entry.copies, ...entry.relates, ...(entry.unitProblem ? [entry.unitProblem] : [])] : [entry]),
          ];
          for (const { line, column } of places) {
            expect(line).toBeGreaterThanOrEqual(range.line);
            expect(line).toBeLessThanOrEqual(range.endLine);
            const written = source.split("\n")[line - 1] as string;
            expect(column).toBeGreaterThan(0);
            expect(column).toBeLessThanOrEqual(written.length + 1);
          }
          // An unknown or malformed command stands where the problem points.
          for (const { rule, message, line, column } of problems) {
            if (rule !== "unknown-command") continue;
            const command = message.replace(/^.* /, "");
            // In the text of an alias, it stands where the alias does.
            if (options === MORE && /@(?:one|two|block|twice)/.test(content)) continue;
            expect((source.split("\n")[line - 1] as string).slice(column - 1)).toMatch(command.slice(0, 2));
            expect(message).toMatch(/^(?:Unknown command|varde does not support) [@\\]\w+$/);
          }
          // Plain data, as the model must be.
          expect(JSON.parse(JSON.stringify(entries)) as CommentEntry[]).toEqual(entries);
        }
      }),
      { numRuns: 3000 },
    );
  });

  /**
   * One exception: Markdown gives what follows the language of a fence (```cpp title) to the highlighter, and so
   * nothing keeps it. The marked words don't stand there.
   *
   * Each marked word must come out exactly as often as it was written, wherever it stands: in text, code, formulas,
   * names, titles, links or HTML. `measured` and the `query` of a reference are left out, because they repeat words.
   */
  it("loses no words and repeats none", async () => {
    const marked = fc.array(fc.oneof(piece, fc.constant("MARK")), { maxLength: 40 }).map((parts) => {
      let count = 0;
      return parts
        .join("")
        .replaceAll("*/", "* /")
        .replaceAll("MARK", () => ` w${count++}w `)
        .replace(/(```|~~~).*/g, "$1");
    });
    await fc.assert(
      fc.property(marked, fc.constantFrom(...styles), fc.constantFrom(OPTIONS, MORE), (content, style, options) => {
        const words = (from: string) => (from.match(/w\d+w/g) ?? []).sort();
        const comments = parse(style(content), options);
        // Text that documents nothing is only in the message about it.
        const orphans = comments.flatMap(({ problems }) => problems.flatMap(({ rule, message }) => (rule === "orphan-comment" ? message : [])));
        const parsed = comments.flatMap(({ entries }) =>
          entries.map((entry) => (entry.type === "docs" ? { ...entry, measured: null, unitProblem: null } : entry)));
        const kept = strings(JSON.parse(JSON.stringify(parsed, (key, value: unknown) => (key === "query" ? undefined : value)))).join("\n");
        // `@copydoc` names its target only in the query.
        const targets = parsed.flatMap((entry) =>
          entry.type === "docs" ? [...entry.copies, ...(entry.internal?.copies ?? [])].map(({ ref }) => ref.query) : []).join("\n");
        expect(words([kept, targets, ...orphans].join("\n"))).toEqual(words(content));
      }),
      { numRuns: 3000 },
    );
  });

  it("finds the same in all comment styles", async () => {
    // Without what only one style can contain, and without lines that look different when their indentation is lost.
    const simple = fc.array(fc.constantFrom("a", "b c", " ", "\n", "\n\n", "\n- ", "@note ", "@param x ", "@c ", "*", "`", "\\f$", "[K]", "."), { maxLength: 30 });
    await fc.assert(
      fc.property(simple, (parts) => {
        const content = `Start ${parts.join("")}`.replaceAll("*/", "* /").replace(/[ \t]+$/gm, "");
        const [line, block] = styles.slice(0, 2).map((style) =>
          parse(style(content)).flatMap(({ entries }) => entries.map((entry) => (entry.type === "docs" ? [entry.docs?.brief, entry.docs?.body] : entry.type))));
        expect(block).toEqual(line);
      }),
    );
  });

  it("copes with deep nesting and long texts", () => {
    for (const part of [">", "- ", "*a ", "[", "(", "`", "@{", "@note ", "\\f$", "<b>", "[K]", "\\", "@c ", "1. ", "<ul><li>", "<table><tr><td>", "<blockquote>", "<code>", "<b><i>", "$x$ ", "@li ", "@two{", "</b>"]) {
      const [parsed] = parse(`/*! ${part.repeat(2000)} */`, MORE);
      expect(parsed?.entries.length).toBeGreaterThan(0);
      // Around the depth from which on the text is shown as written.
      for (let depth = 95; depth < 105; depth++) parse(`/*! ${part.repeat(depth)}*/`);
    }
    const deep = `/*! ${"*a **b ".repeat(200)}w0w${"** c* ".repeat(200)} */`;
    expect(JSON.stringify(parse(deep)[0]?.entries).match(/w0w/g)).toHaveLength(1);
  });

  // With 1000 times as much as this, a program that compares everything with everything would need minutes.
  it("needs no more time per command in a long comment", () => {
    const parts = [
      "@param x a [K].\n\n", "\\f$x\\f$ ", "` `` ", "<!-- ", "\\f[ ", "\\f{a}{ ", "@param[", "```\na\n```\n", "@{ @} ", "@see a,", "@copydoc f\n", "@bad ",
      "@internal ", "@param x a\n\n    b\n", "@param x [a]\n\n[a]: b\n", "@c a/", "$a\\{ ", "$\\{$ ", "$", "$a \\b$", "@throws ", "@code\n",
      "<b>", "</b>", "<b>a</b> ", "<ul><li>", "<li>", "<table><tr><td>a", "<code>", "<pre>", "<style>", "<p>", "<div>\n\n</div>", "<a ", "$x$ ", "@li a\n", "@one ", "@two{a,b} ", "@two{", "@dot ", "@cite a ", "@image html a \"",
    ];
    for (const part of parts) {
      expect(processorTime(() => {
        expect(parse(`/*! ${part.repeat(30_000)} */`, MORE)).toHaveLength(1);
      }), part).toBeLessThan(15_000);
    }
  }, 600_000);

  it("copes with very many blocks", () => {
    expect(parse(`/*! a\n${"```\na\n```\n".repeat(200_000)} */`)).toMatchObject([{ problems: [] }]);
  });

  it("knows where the text is", () => {
    const [parsed] = parse("/// @bad") as [ParsedComment];
    expect(positionAt(parsed.comment, 0)).toMatchObject({ line: 1, column: 5 });
  });
});
