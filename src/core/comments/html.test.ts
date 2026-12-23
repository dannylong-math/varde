/** HTML in comments: SPEC.md section 7.6. Expected results are worked out by reading the comments. */
import { describe, expect, it } from "vitest";
import type { Block, Inline } from "../model.ts";
import { decodeEntities, lengthOf } from "./html.ts";
import { type DocsEntry, parseComment, type ParsedComment } from "./parse.ts";
import { type DocComment, scanComments } from "./scan.ts";

function parse(...lines: string[]): ParsedComment {
  const [comment] = scanComments("a.hpp", ["/**", " * Brief.", " *", ...lines.map((line) => ` * ${line}`), " */"].join("\n"));
  return parseComment(comment as DocComment, { units: { enabled: false, extraSymbols: [] } });
}
const bodyOf = ({ entries }: ParsedComment): Block[] | undefined => (entries[0] as DocsEntry).docs?.body;
/** The body of a comment without problems. */
function read(...lines: string[]): Block[] | undefined {
  const parsed = parse(...lines);
  expect(parsed.problems).toEqual([]);
  return bodyOf(parsed);
}
const complaints = (...lines: string[]) => parse(...lines).problems.map(({ rule, line, column, message }) => `${line}:${column} ${rule}: ${message}`);

const t = (text: string): Inline => ({ type: "text", text });
const p = (...children: (string | Inline)[]): Block => ({ type: "paragraph", children: children.map((child) => (typeof child === "string" ? t(child) : child)) });
const c = (text: string, query: string | null = text): Inline => ({ type: "code", text, ref: query === null ? null : { query, target: null, status: "pending" } });
const styled = (type: "strong" | "emphasis" | "strikethrough" | "subscript" | "superscript", ...children: (string | Inline)[]): Inline =>
  ({ type, children: children.map((child) => (typeof child === "string" ? t(child) : child)) });
const br: Inline = { type: "break" };
const list = (...items: Block[][]): Block => ({ type: "list", ordered: false, start: 1, items });
const table = (header: (string | Inline)[][], rows: (string | Inline)[][][], more: object = {}): Block => {
  const cells = (row: (string | Inline)[][]) => row.map((cell) => cell.map((one) => (typeof one === "string" ? t(one) : one)));
  return { type: "table", align: (rows[0] ?? header).map(() => null), header: cells(header), rows: rows.map(cells), ...more };
};

describe("styles", () => {
  it.each<[string, string, Block[]]>([
    ["bold and italic", "<b>a</b> <STRONG>b</STRONG> <i>c</i> <em>d</em>", [p(styled("strong", "a"), " ", styled("strong", "b"), " ", styled("emphasis", "c"), " ", styled("emphasis", "d"))]],
    ["others", "<s>a</s> x<sub>i</sub><sup>2</sup>", [p(styled("strikethrough", "a"), " x", styled("subscript", "i"), styled("superscript", "2"))]],
    ["tags that only keep their contents", '<span class="x" onclick="y">a</span> <u>b</u>', [p("a b")]],
    ["Markdown and commands inside", "<b>a *b* @p c</b>", [p(styled("strong", "a ", styled("emphasis", "b"), " ", c("c", null)))]],
    ["Markdown around it", "*a <b>c</b>*", [p(styled("emphasis", "a ", styled("strong", "c")))]],
    ["a displayed formula in a heading", "# <b>a</b> @f[x@f] b", [{ type: "heading", level: 1, children: [styled("strong", "a"), t(" "), { type: "math", tex: "x" }, t(" b")] }]],
    ["the wrong order", "<b>a<i>b</b>c</i>", [p(styled("strong", "a", styled("emphasis", "b")), styled("emphasis", "c"))]],
    // The end is in another part of the tree, so the style ends with that.
    ["a start inside of Markdown only", "*a <b>b* c</b>", [p(styled("emphasis", "a ", styled("strong", "b")), " c")]],
    ["nothing between them", "a<b></b>", [p("a")]],
    ["line breaks", "a<br>b<br/>c</br>d", [p("a", br, "b", br, "c", br, "d")]],
  ])("%s", (_, source, expected) => {
    expect(read(source)).toEqual(expected);
  });

  it("end with the item of Markdown that they start in", () => {
    expect(read("- <b>a", "- b</b>")).toEqual([list([p(styled("strong", "a"))], [p("b")])]);
  });

  it("go on in the next paragraph", () => {
    expect(read("<b>a", "", "b</b> c")).toEqual([p(styled("strong", "a")), p(styled("strong", "b"), " c")]);
  });
});

describe("links and pictures", () => {
  it.each<[string, string, Block[]]>([
    ["a link", '<a href="https://x.org/?a=1&amp;b=2" title="T" onclick="z">a</a>', [p({ type: "link", url: "https://x.org/?a=1&b=2", title: "T", children: [t("a")] })]],
    ["quotes and none", "<a href='u'>a</a> <a href=v>b</a>", [p({ type: "link", url: "u", title: null, children: [t("a")] }, " ", { type: "link", url: "v", title: null, children: [t("b")] })]],
    ["places", '<a name="A"></a>a <b id="B">b</b> <a>c</a>', [p({ type: "anchor", id: "A" }, "a ", { type: "anchor", id: "B" }, styled("strong", "b"), " c")]],
    ["a place that ends itself", '<a name="A"/>a <a id=B />b<a/>', [p({ type: "anchor", id: "A" }, "a ", { type: "anchor", id: "B" }, "b")]],
    ["no place with a space in its name", '<a name="A b"></a>a', [p("a")]],
    ["a picture", '<img src="u" alt="A" title="T" width="50%" height=3 onerror="x">', [p({ type: "image", url: "u", alt: "A", title: "T", width: "50%" })]],
    ["a picture without an address", '<img alt="A">', [p("A")]],
    ["only the first of two attributes", "<img src=a src=b>", [p({ type: "image", url: "a", alt: "", title: null })]],
    ["what only looks like one", "<https://x.org>", [p({ type: "link", url: "https://x.org", title: null, children: [t("https://x.org")] })]],
  ])("%s", (_, source, expected) => {
    expect(read(source)).toEqual(expected);
  });

  it("of a width that CSS understands", () => {
    expect(["300", "300px", "12.5%", "0", "auto", "3em", undefined].map(lengthOf)).toEqual(["300px", "300px", "12.5%", null, null, null, null]);
  });
});

describe("code", () => {
  it.each<[string, string[], Block[]]>([
    ["names are links", ["<tt>Box::size()</tt> <code>a b</code> <kbd>Ctrl</kbd>"], [p(c("Box::size()"), " ", c("a b", null), " ", c("Ctrl"))]],
    ["over two lines", ["<code>a", "b</code>"], [p(c("a b", null))]],
    ["entities, escapes and unknown tags", ["<code>a &lt;b&gt; \\<c\\> <dim></code>"], [p(c("a <b> <c> <dim>", null))]],
    ["no emphasis", ["<code>*a* _b_</code>"], [p(c("*a* _b_", null))]],
    ["tags are left out", ["<code>a <b>b</b></code>"], [p(c("a b", null))]],
    ["styles of commands too", ["<tt>x @p y @b z</tt>"], [p(c("x y z", null))]],
    ["commands that mean nothing there", ["<code>@note</code>"], [p(c("@note", null))]],
    ["formulas", ["<code>a \\f$x\\f$ b</code>"], [p(c("a ", null), { type: "math", tex: "x" }, c(" b", null))]],
    ["a link", ['<code>@ref a::b "it"</code>'], [p({ type: "symbol", ref: { query: "a::b", target: null, status: "pending" }, children: [c("it", null)] })]],
    ["a word in it, up to the end of the tag", ["<b>@c x</b>@p y<br>"], [p(styled("strong", c("x")), c("y", null), br)]],
    ["protected signs", ["<code>a@@b `c`</code>"], [p(c("a@b `c`", null))]],
    ["nothing", ["a<code></code>"], [p("a")]],
    ["templates", ["<code>vector<b></code> <tt>Foo<li></tt>"], [p(c("vector<b>"), " ", c("Foo<li>"))]],
    ["templates in a block", ["<pre>", "Foo<b> x;<br>map<dt> <i>y</i>;", "</pre>"], [{ type: "verbatim", text: "Foo<b> x;\nmap<dt> y;" }]],
    ["tags that need no end", ["<code>a <p> b</code>"], [p(c("a <p> b", null))]],
    ["a line break", ["<code>a<br>b</code>"], [p(c("a b", null))]],
    ["a block", ["<pre>", "  a &lt; b", "   *c* \\f$x\\f$ <b>d</b>", "</pre>"], [{ type: "verbatim", text: "a < b\n *c* \\f$x\\f$ d" }]],
  ])("%s", (_, source, expected) => {
    expect(read(...source)).toEqual(expected);
  });
});

describe("blocks", () => {
  it.each<[string, string[], Block[]]>([
    ["paragraphs", ["a <p>b</p>c", "", '<p id="A">d'], [p("a"), p("b"), p("c"), p({ type: "anchor", id: "A" }, "d")]],
    ["headings", ["<h3>A <i>b</i></h3>", "c", "<h2></h2>"], [{ type: "heading", level: 3, children: [t("A "), styled("emphasis", "b")] }, p("c")]],
    ["a rule", ["a", "<hr></hr>", "b"], [p("a"), { type: "rule" }, p("b")]],
    ["divisions", ["<div class='x'>", "<center>a</center>", "b", "</div>"], [p("a"), p("b")]],
    ["quotes", ["<blockquote>a</blockquote>", "<blockquote></blockquote>"], [{ type: "quote", children: [p("a")] }]],
    ["a list", ["<ul>", "<li>a</li>", "<li>b", "", "c", "<li>d", "</ul>"], [list([p("a")], [p("b"), p("c")], [p("d")])]],
    ["a numbered list", ['<ol start="3"><li>a</ol>'], [{ type: "list", ordered: true, start: 3, items: [[p("a")]] }]],
    ["names for lists", ['<ul id="A"><li>a</ul>', '<dl id="B"><dt>b</dl>'], [list([p({ type: "anchor", id: "A" }, "a")]), list([p(styled("strong", { type: "anchor", id: "B" }, "b"))])]],
    ["lists in each other", ["<ul><li>a<ul><li>b</li></ul></li><li>c</ul>"], [list([p("a"), list([p("b")])], [p("c")])]],
    ["text of a list in no item", ["<ul>a<li>b</li>c</ul>"], [list([p("a")], [p("b"), p("c")])]],
    ["nothing in a list", ["a<ul></ul><dl></dl>"], [p("a")]],
    ["items without a list", ["a", "<li>b", "<li>c"], [p("a"), list([p("b")], [p("c")])]],
    ["Markdown inside", ["<ul>", "<li>", "- a", "- b", "</li>", "</ul>"], [list([list([p("a")], [p("b")])])]],
    ["in a list of Markdown", ["- a", "  <ul>", "  <li>b</li>", "  </ul>", "- c"], [list([p("a"), list([p("b")])], [p("c")])]],
    ["in a numbered one", ["1. a", "   <p>b", "", "c"], [{ type: "list", ordered: true, start: 1, items: [[p("a"), p("b")]] }, p("c")]],
    ["after a list in a list", ["- a", "  - b", "", "<p>c"], [list([p("a"), list([p("b")])]), p("c")]],
    ["terms", ["<dl><dt>A<dd>a<dd>b<dt></dt><dd>c</dl>"], [list([p(styled("strong", "A")), p("a"), p("b")], [p("c")])]],
    ["descriptions without terms", ["<dl>x<dd>a</dl>"], [list([p("x"), p("a")])]],
    ["terms after a command in the list", ["<dl><dt>A", "@note a", "<dt>B</dt></dl>"], [
      list([p(styled("strong", "A"))]), { type: "note", kind: "note", title: null, children: [p("a"), list([p(styled("strong", "B"))])] },
    ]],
    ["a row after a command in the table", ["<table><tr><td>A", "@note a", "<tr><td>B</table>"], [table([], [[["A"]]]), { type: "note", kind: "note", title: null, children: [p("a"), p("B")] }]],
    ["indented as no code", ["    <div>", "    a", "    </div>"], [p("a")]],
    ["in the middle of indented code", ["    int a;", "    <ul>", "    int b;"], [{ type: "code", lang: "", text: "int a;\n<ul>\nint b;" }]],
    ["code of Markdown", ["<div>", "```", "<b>", "```", "</div>"], [{ type: "code", lang: "", text: "<b>" }]],
    ["blank lines in the text of a command", ["@note a", "<ul>", "", "<li>b", "", "</ul>", "c", "", "d"], [
      { type: "note", kind: "note", title: null, children: [p("a"), list([p("b")]), p("c")] }, p("d"),
    ]],
    ["elements that overlap", ["<ul><li>a<div>b</ul></div>c"], [list([p("a"), p("b")]), p("c")]],
    ["a heading ends the text of a command", ["@note a", "<h2>B</h2>"], [{ type: "note", kind: "note", title: null, children: [p("a")] }, { type: "heading", level: 2, children: [t("B")] }]],
  ])("%s", (_, source, expected) => {
    expect(read(...source)).toEqual(expected);
  });
});

describe("tables", () => {
  it.each<[string, string[], Block[]]>([
    ["with a header", ["<table>", "<tr><th>A</th><th>B</th></tr>", "<tr><td>a</td><td><b>b</b></td></tr>", "</table>"], [table([["A"], ["B"]], [[["a"], [styled("strong", "b")]]])]],
    ["without one, and without ends", ["<table><tbody><tr><td>a<td>b<tr><th>c<td>d</tbody></table>"], [table([], [[["a"], ["b"]], [["c"], ["d"]]])]],
    ["with a caption", ["<table><caption>C <i>d</i></caption><thead><tr><th>A</thead><tr><td>a</table>"], [table([["A"]], [[["a"]]], { caption: [t("C "), styled("emphasis", "d")] })]],
    ["with only a caption", ["<table><caption>C</caption></table>"], [p("C")]],
    ["with nothing", ["a<table></table>"], [p("a")]],
    ["with spans and places", ['<table><tr><th colspan="2" align="center">A<th align=RIGHT>B<tr><td rowspan=2>a<td align="left">b<td align="justify">c<tr><td colspan=0>d</table>'], [
      {
        ...table([["A"], ["B"]], [[["a"], ["b"], ["c"]], [["d"]]]), align: [null, "left", "right"],
        spans: [{ row: 0, cell: 0, columns: 2, rows: 1 }, { row: 1, cell: 0, columns: 1, rows: 2 }],
      } as Block,
    ]],
    ["with spans, but no header", ["<table><tr><td colspan=2>a</table>"], [table([], [[["a"]]], { spans: [{ row: 1, cell: 0, columns: 2, rows: 1 }] })]],
    ["with names for its parts", ['<table id="T"><thead id="H"><tr id="R"><th id="C">A</table>', "<table id=U></table>"], [
      table([[{ type: "anchor", id: "T" }, { type: "anchor", id: "H" }, { type: "anchor", id: "R" }, { type: "anchor", id: "C" }, "A"]], []), p({ type: "anchor", id: "U" }),
    ]],
    ["with cells in no row, and text in no cell", ["<table><td>a<td>b</table>", "<table>x<tr>y</table>"], [table([], [[["a"], ["b"]]]), table([], [[["x"]], [["y"]]])]],
  ])("%s", (_, source, expected) => {
    expect(read(...source)).toEqual(expected);
  });

  it("say everything in one cell that is more than text", () => {
    const cell = (...source: string[]) => (read("<table><tr><td>", ...source, "</td></tr></table>")?.[0] as Extract<Block, { type: "table" }>).rows[0]?.[0];
    expect(cell("a", "", "b")).toEqual([t("a"), br, t("b")]);
    expect(cell("- a", "- b")).toEqual([t("• a"), br, t("• b")]);
    expect(cell("<h2>A</h2>")).toEqual([styled("strong", "A")]);
    expect(cell("\\f[x\\f]")).toEqual([{ type: "math", tex: "x" }]);
    expect(cell("\\f{align*}{a\\f}")).toEqual([{ type: "math", tex: "\\begin{aligned}\na\n\\end{aligned}" }]);
    expect(cell("@code", "a", "@endcode")).toEqual([c("a", null)]);
    expect(cell("@snippet a.cpp b")).toEqual([{ type: "unknown-command", text: "@snippet a.cpp b" }]);
    expect(cell("@snippet a.cpp")).toEqual([{ type: "unknown-command", text: "@snippet a.cpp" }]);
    expect(cell("<!-- a -->")).toEqual([{ type: "html", html: "<!-- a -->" }]);
    expect(cell('@image html a.png "A"')).toEqual([{ type: "image", url: "a.png", alt: "", title: null, isFile: true }, br, t("A")]);
    expect(cell("@image html a.png")).toEqual([{ type: "image", url: "a.png", alt: "", title: null, isFile: true }]);
    expect(cell("<table><caption>C</caption><tr><td>a<td>b<tr><td>c</table>")).toEqual([t("C"), br, t("a b "), br, t("c")]);
    expect(cell("<table><tr><td>a</table>")).toEqual([t("a")]);
    expect(cell("> a", "", "---")).toEqual([t("a"), br]);
  });
});

describe("what is no HTML", () => {
  it.each<[string, string, string]>([
    ["a template", "std::vector<double> and Point<dim, T>", "std::vector<double> and Point<dim, T>"],
    ["at the start of a line", "<dim> is a number", "<dim> is a number"],
    ["with the name of a tag, right after a word", "Point<b> and Box<p>", "Point<b> and Box<p>"],
    ["with the name of a part of a list or table", "Step<dt>, Box<li> and Map<td, tr>", "Step<dt>, Box<li> and Map<td, tr>"],
    ["escaped", "\\<b\\> &lt;b&gt;", "<b> <b>"],
    ["a comparison", "a < b and b > c", "a < b and b > c"],
  ])("%s", (_, source, expected) => {
    expect(read(source)).toEqual([p(expected)]);
  });

  it("in backticks", () => {
    expect(read("`<b>`")).toEqual([p(c("<b>", null))]);
  });
});

describe("mistakes", () => {
  it("reports tags without a counterpart, and shows them", () => {
    const parsed = parse("a <b>c", "", "d</i>");
    expect(bodyOf(parsed)).toEqual([p("a <b>c"), p("d</i>")]);
    expect(complaints("a <b>c", "", "d </i>")).toEqual(["4:6 malformed-command: <b> needs a </b>", "6:6 malformed-command: </i> has no <i> before it"].toSorted((a) => (a.startsWith("6") ? -1 : 1)));
    expect(complaints("a <code>b", "", "c</code>", "<pre>")).toEqual([
      "4:6 malformed-command: <code> needs a </code>", "6:5 malformed-command: </code> has no <code> before it", "7:4 malformed-command: <pre> needs a </pre>",
    ]);
  });

  it("reports parts of a list or table that is not there, and shows them", () => {
    expect(bodyOf(parse("The step <dt> is", "small. <td>b </td>"))).toEqual([p("The step <dt> is small. <td>b </td>")]);
    expect(complaints("The step <dt> is", "small. <td>b </td>", "x </tr>")).toEqual([
      "4:13 malformed-command: <dt> needs a <dl> around it", "5:11 malformed-command: <td> needs a <table> around it", "6:6 malformed-command: </tr> needs a <table> around it",
    ]);
    // Once is enough.
    expect(bodyOf(parse("<table>", "<tr><td>a"))).toEqual([p("<table> <tr><td>a")]);
    expect(complaints("<table>", "<tr><td>a")).toEqual(["4:4 malformed-command: <table> needs a </table>"]);
  });

  it("leaves out scripts and styles, and says so", () => {
    const parsed = parse("a<script>alert('<b>')</script>b", "<style>", "a { }", "", "</style>", "<script>x");
    expect(bodyOf(parsed)).toEqual([p("ab <script>x")]);
    expect(parsed.problems.map(({ rule, line, message }) => [rule, line, message])).toEqual([
      ["left-out", 4, "What is between <script> and </script> is not shown"], ["left-out", 5, "What is between <style> and </style> is not shown"],
      ["malformed-command", 9, "<script> needs a </script>"],
    ]);
  });

  it("never lets an address run something: the pages check it", () => {
    expect(read('<a href="javascript:alert(1)">a</a>')).toEqual([p({ type: "link", url: "javascript:alert(1)", title: null, children: [t("a")] })]);
  });
});

it("leaves out tags that are too deep in each other, but nothing in them", () => {
  const depthOf = (value: unknown, key: string): number => {
    if (typeof value !== "object" || value === null) return 0;
    return ((value as { type?: string }).type === key ? 1 : 0) + Math.max(0, ...Object.values(value).map((one) => depthOf(one, key)));
  };
  const many = (tag: string, end: string) => read(`${tag.repeat(150)}word${end.repeat(150)}`);
  const styles = many("<b>", "</b>");
  expect(depthOf(styles, "strong")).toBe(100);
  expect(JSON.stringify(styles)).toContain("word");
  const lists = many("<ul><li>", "</li></ul>");
  expect(depthOf(lists, "list")).toBe(50);
  expect(JSON.stringify(lists)).toContain("word");
});

it("reads entities", () => {
  expect(decodeEntities("&constructor;")).toBe("&constructor;");
  expect(decodeEntities("&amp;&lt;&#65;&#x42;&nope;&#0;&#xD800;&#x110000;&")).toBe("&<AB&nope;\ufffd\ufffd\ufffd&");
});
