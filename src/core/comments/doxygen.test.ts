/** Aliases, dollars and the smaller commands of Doxygen: SPEC.md section 7.6. */
import { describe, expect, it } from "vitest";
import type { Block, Inline } from "../model.ts";
import { type DocsEntry, parseComment, type ParsedComment, type ParseOptions } from "./parse.ts";
import { type DocComment, scanComments } from "./scan.ts";

function parse(source: string, comments: ParseOptions["comments"] = {}): ParsedComment {
  const [comment] = scanComments("a.hpp", source.split("\n").map((line) => `/// ${line}`).join("\n"));
  return parseComment(comment as DocComment, { units: { enabled: false, extraSymbols: [] }, comments });
}
const docsOf = ({ entries }: ParsedComment) => (entries[0] as DocsEntry).docs;
/** The blocks of a comment without problems, with its brief as the first. */
function read(source: string, comments: ParseOptions["comments"] = {}): Block[] {
  const parsed = parse(source, comments);
  expect(parsed.problems).toEqual([]);
  const docs = docsOf(parsed);
  return [...(docs?.brief.length ? [{ type: "paragraph" as const, children: docs.brief }] : []), ...(docs?.body ?? [])];
}
const complaints = (source: string, comments: ParseOptions["comments"] = {}) =>
  parse(source, comments).problems.map(({ rule, line, column, message }) => `${line}:${column} ${rule}: ${message}`);

const t = (text: string): Inline => ({ type: "text", text });
const p = (...children: (string | Inline)[]): Block => ({ type: "paragraph", children: children.map((child) => (typeof child === "string" ? t(child) : child)) });
const c = (text: string): Inline => ({ type: "code", text, ref: { query: text, target: null, status: "pending" } });
const m = (tex: string): Inline => ({ type: "math", tex });
const unknown = (text: string): Inline => ({ type: "unknown-command", text });
const note = (kind: "note" | "par" | "see", title: string | null, ...children: Block[]): Block => ({ type: "note", kind, title: title === null ? null : [t(title)], children });

describe("aliases", () => {
  const aliases = {
    one: "a **b** @c f", two: "\\1 and @c \\2", flags: "@note Needs \\1.", nested: "(@two{\\1,x})", loop: "@loop", gone: "", again: "\\1\\1",
    ping: "@pong", pong: "@ping",
  };

  it.each<[string, string, Block[]]>([
    ["without arguments", "x @one, y", [p("x a ", { type: "strong", children: [t("b")] }, " ", c("f"), ", y")]],
    ["with a backslash", "\\one", [p("a ", { type: "strong", children: [t("b")] }, " ", c("f"))]],
    ["with arguments", "@two{f(a\\, b), g}", [p("f(a, b) and ", c("g"))]],
    ["with braces in one", "@flags{a {b} \\{ c, d}", [note("note", null, p("Needs a {b} { c, d."))]],
    ["in each other", "@nested{a}", [p("(a and ", c("x"), ")")]],
    ["in an argument", "@flags{@two{a,b}}", [note("note", null, p("Needs a and ", c("b"), "."))]],
    ["in an argument with other commands", "@flags{@c x @two{a,b}}", [note("note", null, p("Needs ", c("x"), " a and ", c("b"), "."))]],
    ["with commas in an argument", "@two{@again{a,b},c}", [p("a,ba,b and ", c("c"))]],
    ["with commas that belong to one in an argument", "@flags{@two{a\\, b,c}}", [note("note", null, p("Needs a, b and ", c("c"), "."))]],
    ["not in indented code", "a\n\n    @one\n\n@one", [p("a"), { type: "code", lang: "", text: "@one" }, p("a ", { type: "strong", children: [t("b")] }, " ", c("f"))]],
    ["twice the same", "@again{a} @again{b}", [p("aa bb")]],
    ["for nothing", "a @gone b", [p("a  b")]],
    ["with nothing in the braces", "a @again{} b", [p("a  b")]],
    ["not in code or formulas", "`@one` \\f$\\one\\f$", [p({ type: "code", text: "@one", ref: null }, " ", m("\\one"))]],
    ["not as a part of a word", "a@one b", [p("a@one b")]],
  ])("%s", (_, source, expected) => {
    expect(read(source, { aliases })).toEqual(expected);
  });

  it("can be blocks", () => {
    expect(read("x\n@block{int a;\\, b}\ny", { aliases: { block: "@code\n\\1\n@endcode" } })).toEqual([p("x"), { type: "code", lang: "cpp", text: "int a;, b" }, p("y")]);
  });

  it("keep the places of what is around them", () => {
    expect(complaints("a @lines{x} @bad\n@bad", { aliases: { lines: "b\nc \\1 @worse\nd" } })).toEqual([
      "1:7 unknown-command: Unknown command @worse", "1:17 unknown-command: Unknown command @bad", "2:5 unknown-command: Unknown command @bad",
    ]);
  });

  it("are shown as written, and reported, when they can't be replaced", () => {
    expect(docsOf(parse("a @two{b} c", { aliases }))?.brief).toEqual([t("a "), unknown("@two"), t("{b} c")]);
    expect(complaints("@two{b}", { aliases })).toEqual(["1:5 malformed-command: @two needs 2 texts, with commas between them, in braces"]);
    expect(complaints("@flags x", { aliases })).toEqual(["1:5 malformed-command: @flags needs 1 text in braces"]);
    expect(complaints("@two{a, b", { aliases })).toEqual(["1:5 malformed-command: @two needs 2 texts, with commas between them, in braces"]);
    expect(complaints("a @loop", { aliases })).toEqual(["1:7 malformed-command: @loop needs a text in which it is not itself"]);
    expect(complaints("a @ping", { aliases })).toEqual(["1:7 malformed-command: @ping needs a text in which it is not itself"]);
  });

  it("reports one in the braces of another only if that is right", () => {
    expect(complaints("@two{@again{x}} @again", { aliases })).toEqual([
      "1:5 malformed-command: @two needs 2 texts, with commas between them, in braces", "1:21 malformed-command: @again needs 1 text in braces",
    ]);
  });

  it.each([150, 3000])("can't be in each other too often, such as %i times", (times) => {
    const parsed = parse(`${"@again{".repeat(times)}x${"}".repeat(times)}`, { aliases: { again: "\\1" } });
    expect(parsed.problems.map(({ message }) => message)).toEqual(["@again needs a text in which it is not itself"]);
  });

  it("don't take long when they are wrong at every depth", () => {
    const names = Array.from({ length: 40 }, (_, index) => "i".repeat(index + 1));
    const wrong = Object.fromEntries(names.flatMap((name) => [[`a${name}`, "\\1"], [`b${name}`, `@b${name}{\\1}`]]));
    const parsed = parse(`${names.map((name) => `@a${name}{@b${name}{`).join("")}x${"}}".repeat(40)}`, { aliases: wrong });
    expect(parsed.problems.length).toBeGreaterThan(0);
  }, 5000);

  it("don't grow without an end", () => {
    const many = Object.fromEntries(Array.from({ length: 20 }, (_, index) => [`a${"i".repeat(index)}`, index === 19 ? "word" : `@a${"i".repeat(index + 1)} `.repeat(10)]));
    const parsed = parse("@a", { aliases: many });
    expect(JSON.stringify(parsed.entries).length).toBeLessThan(10_000_000);
    expect(parsed.problems.length).toBeGreaterThan(0);
  });
});

describe("lists with @li", () => {
  const items = (...all: Block[][]): Block => ({ type: "list", ordered: false, start: 1, items: all });
  it.each<[string, string, Block[]]>([
    ["indented like code", "Modes:\n    @li fast\n      and wild\n    @li slow", [p("Modes:"), items([p("fast and wild")], [p("slow")])]],
    ["with HTML in an item", "@li First:\n  <ul><li>x</li></ul>\n@li Second", [items([p("First:"), items([p("x")])], [p("Second")])]],
    ["with HTML in an item that starts in a line", "a @li First:\n  <ul><li>x</li></ul>\n@li Second", [p("a"), items([p("First:"), items([p("x")])], [p("Second")])]],
    ["with the text on the next line", "@li\n  a\n@li b", [items([p("a")], [p("b")])]],
    ["in a list of Markdown", "- a\n  @li b\n  @li c", [items([p("a"), items([p("b")], [p("c")])])]],
    ["right after a command", "@note @li fast\n      @li slow", [note("note", null, items([p("fast")], [p("slow")]))]],
  ])("%s", (_, source, expected) => {
    expect(read(source)).toEqual(expected);
  });
});

it("takes \\arg between dollars for TeX", () => {
  expect(complaints("The phase $\\arg(z)$ of z.")).toEqual(["1:15 malformed-command: $ ... $ is not a formula in documentation comments, as in Doxygen"]);
});

it("ends the key of @cite before the marks of Markdown", () => {
  const cite = (key: string): Inline => ({ type: "citation", key, number: null });
  expect(read("*See @cite a84*, _@cite b_ and @cite c_d_.")).toEqual([p({ type: "emphasis", children: [t("See "), cite("a84")] }, ", ", { type: "emphasis", children: [cite("b")] }, " and ", cite("c_d_"), ".")]);
  expect(read("|A|\n|-|\n|@cite a|")).toEqual([{ type: "table", align: [null], header: [[t("A")]], rows: [[[cite("a")]]] }]);
});

describe("dollars", () => {
  it("are not a formula when the second starts a word", () => {
    expect(docsOf(parse("Reads $HOME and $PATH.", { dollars: true }))?.brief).toEqual([t("Reads $HOME and $PATH.")]);
    expect(complaints("Reads $HOME and $PATH.", { dollars: true })).toEqual([
      "1:11 malformed-command: $ needs another $ in the same paragraph", "1:21 malformed-command: $ needs another $ in the same paragraph",
    ]);
    expect(read("$ x $ and $y $, $$z $$", { dollars: true })).toEqual([p(m("x"), " and ", m("y"), ","), { type: "math", tex: "z" }]);
  });

  it.each<[string, string, Block[]]>([
    ["formulas", "a $x^2$, $ y $ b", [p("a ", m("x^2"), ", ", m("y"), " b")]],
    ["over two lines", "$x\n+ y$", [p(m("x\n+ y"))]],
    ["blocks", "a\n$$x\n+ y$$\nb", [p("a"), { type: "math", tex: "x\n+ y" }, p("b")]],
    ["next to words", "the $L_2$-norm", [p("the ", m("L_2"), "-norm")]],
    ["with commands of TeX", "$\\b x \\cite \\alpha_1 * \\{a\\} \\$ [K]$", [p(m("\\b x \\cite \\alpha_1 * \\{a\\} \\$ [K]"))]],
    ["escaped", "a \\$x$y$", [p("a $x", m("y"))]],
    ["prices", "$5 or $6", [p("$5 or $6")]],
    ["nothing", "$$$$ $ $", [p("$$$$ $ $")]],
    ["not in code", "`$x$`", [p({ type: "code", text: "$x$", ref: null })]],
    ["next to the other notation", "$x$ \\f$y\\f$", [p(m("x"), " ", m("y"))]],
  ])("%s", (_, source, expected) => {
    expect(read(source, { dollars: true })).toEqual(expected);
  });

  it("reports one that is alone", () => {
    expect(complaints("a $x", { dollars: true })).toEqual(["1:7 malformed-command: $ needs another $ in the same paragraph"]);
    expect(complaints("a $$x\n\n$$", { dollars: true })).toEqual([
      "1:7 malformed-command: $$ needs another $$ in the same paragraph", "3:5 malformed-command: $$ needs another $$ in the same paragraph",
    ]);
  });

  it("are only text without the option", () => {
    expect(read("a $x^2$ $$y$$")).toEqual([p("a $x^2$ $$y$$")]);
  });
});

describe("formulas that KaTeX has other names for", () => {
  it.each([
    ["\\f{eqnarray*}{\na &=& b\n\\f}", "\\begin{darray}{rcl}\na &=& b\n\\end{darray}"],
    ["\\f[\\begin{eqnarray}a\\end{eqnarray}\\f]", "\\begin{darray}{rcl}a\\end{darray}"],
    ["\\f{align*}{\na\n\\f}", "\\begin{align*}\na\n\\end{align*}"],
  ])("%s", (source, tex) => {
    expect(read(source)).toEqual([{ type: "math", tex }]);
  });

  it("in a sentence", () => {
    expect(read("\\f$\\begin{align*}a\\end{align*}\\f$")).toEqual([p(m("\\begin{aligned}a\\end{aligned}"))]);
    expect(read("\\f$\\begin{gather}a\\end{gather}\\f$")).toEqual([p(m("\\begin{gathered}a\\end{gathered}"))]);
    expect(read("\\f$\\begin{equation*}a\\end{equation*}\\f$")).toEqual([p(m("a"))]);
  });
});

describe("small commands", () => {
  it.each<[string, string, Block[]]>([
    ["@em, @e, @a", "@em a @e b @a c", [p({ type: "emphasis", children: [t("a")] }, " ", { type: "emphasis", children: [t("b")] }, " ", { type: "emphasis", children: [t("c")] })]],
    ["@b", "@b a.", [p({ type: "strong", children: [t("a")] }, ".")]],
    ["@li and @arg", "x\n@li a\n  b\n@arg c", [p("x"), { type: "list", ordered: false, start: 1, items: [[p("a b")], [p("c")]] }]],
    ["@li in a line", "x @li a", [p("x"), { type: "list", ordered: false, start: 1, items: [[p("a")]] }]],
    ["@sa", "x\n@sa f", [p("x"), note("see", null, p({ type: "symbol", ref: { query: "f", target: null, status: "pending", isPlain: true }, children: [t("f")] }))]],
    ["@author and others", "x\n@author A B\n@date 2020", [p("x"), note("par", "Author", p("A B")), note("par", "Date", p("2020"))]],
    ["@cite", "see @cite a:b-1_2. Or \\cite c, d", [p("see ", { type: "citation", key: "a:b-1_2", number: null }, ". Or ", { type: "citation", key: "c", number: null }, ", d")]],
  ])("%s", (_, source, expected) => {
    expect(read(source)).toEqual(expected);
  });

  const plain = (text: string): Inline => ({ type: "text", text, isPlain: true });
  const code = (text: string): Inline => ({ type: "code", text, ref: null });
  const strong = (...children: Inline[]): Inline => ({ type: "strong", children });
  it.each<[string, string, Block[]]>([
    ["signs after @", "a@<b@> @# @& @% @\"x@\" a@@b", [p("a<b> # & % \"x\" a@b")]],
    ["signs after @ in code of HTML", "<tt>cell-@>f(A@<int@>)</tt>", [p(code("cell->f(A<int>)"))]],
    ["signs after @ in the word of a command", "@p A@<int@>", [p(code("A<int>"))]],
    ["signs after @ in addresses and after words", "u@$H C@# https://a.b/@%C3 a", [p("u@$H C@# ", { type: "link", url: "https://a.b/@%C3", title: null, children: [t("https://a.b/@%C3")] }, " a")]],
    ["% before a word", "%Box, (%Box) and a::%Box", [p(plain("Box"), ", (", plain("Box"), ") and a::", plain("Box"))]],
    ["% before the name of a symbol", "%a::Box::f() or %f()", [p(plain("a::Box::f()"), " or ", plain("f()"))]],
    ["% before a word in bold", "<b>%Box</b> **%Box** @b %Box", [p(strong(plain("Box")), " ", strong(plain("Box")), " ", strong(plain("Box")))]],
    ["% before a word in code of HTML", "<code>%Box</code> <code>Box</code>", [p(code("Box"), " ", c("Box"))]],
    ["% in quotes", "\"%d a %d\" and '%s' \"a\" %Box", [p("\"%d a %d\" and '%s' \"a\" ", plain("Box"))]],
    ["% in verbatim HTML", "x\n<pre>f(%d)\n %d</pre>", [p("x"), { type: "verbatim", text: "f(%d)\n %d" }]],
    ["% after @c and @p", "@c %Box @p %Box", [p(code("Box"), " ", code("Box"))]],
    ["% in titles", "x\n@par The %Box\ny", [p("x"), { type: "note", kind: "par", title: [t("The "), plain("Box")], children: [p("y")] }]],
    ["% in captions", "x\n@image html a.png \"A %Box\"", [p("x"), { type: "figure", children: [{ type: "image", url: "a.png", alt: "", title: null, isFile: true }], caption: "A Box" }]],
    ["% that is something else", "50% of 5%of `%d` [a](b/%C3%A4) a%b 5 % c", [
      p("50% of 5%of ", code("%d"), " ", { type: "link", url: "b/%C3%A4", title: null, children: [t("a")] }, " a%b 5 % c"),
    ]],
  ])("read escapes: %s", (_, written, expected) => expect(read(written)).toEqual(expected));

  it.each(["https://a.b/F_(%C3%9Cb)", "https://a.b/X#%C3%9Cb", "https://a.b/x,%C3%9C", "https://a.b/@%C3%9C"])("leave the address %s as it is", (url) => {
    const link = (text: string): Inline => ({ type: "link", url, title: null, children: [t(text)] });
    expect(read(`<${url}> [x](${url})`)).toEqual([p(link(url), " ", link("x"))]);
    expect(read(`[r]\n\n[r]: ${url}`)).toEqual([p(link("r"))]);
  });

  it("don't make documentation of a label", () => {
    const { entries, problems } = parse("@}  // end of %Box");
    expect([entries.some((entry) => "docs" in entry && entry.docs), problems.map(({ rule }) => rule)]).toEqual([false, ["orphan-comment"]]);
  });

  it("count in the titles of pages", () => {
    expect(parse("@page p C@# bindings of %Box").entries[0]).toMatchObject({ target: { title: "C@# bindings of Box" } });
  });

  it("have other names for some sections", () => {
    const docs = docsOf(parse("x\n@returns r\n@result s\n@exception E e"));
    expect([docs?.returns?.description, docs?.throws.map(({ type }) => type)]).toEqual([[p("r"), p("s")], ["E"]]);
  });

  it("need what they are about", () => {
    expect(complaints("@em\n\n@b\n\n@cite\n\n@relates\n\n@image a.png")).toEqual([
      "1:5 malformed-command: @em needs a word", "3:5 malformed-command: @b needs a word", "5:5 malformed-command: @cite needs the key of an entry in the bibliography",
      "7:5 malformed-command: @relates needs the name of a class", "9:5 malformed-command: @image needs a format and a file, as in @image html a.png",
    ]);
  });
});

describe("@image", () => {
  const image = (url: string, more: object = {}): Inline => ({ type: "image", url, alt: "", title: null, isFile: true, ...more });
  it.each<[string, string, string | null, Inline]>([
    ["a file", "@image html a/b.png", null, image("a/b.png")],
    ["a caption", '@image html a.png "The \\"A\\""', 'The "A"', image("a.png")],
    ["an empty caption", '@image html a.png ""', null, image("a.png")],
    ["a size", '@image{inline} html "a b.png" "A" height=3 width=50%', "A", image("a b.png", { width: "50%" })],
    ["an address", "@image html https://x.org/a.png width=300", null, { type: "image", url: "https://x.org/a.png", alt: "", title: null, width: "300px" }],
  ])("with %s", (_, source, caption, picture) => {
    expect(read(`x\n${source}\ny`)).toEqual([p("x"), { type: "figure", children: [picture], caption }, p("y")]);
  });

  it("of another format is left out", () => {
    const parsed = parse('x\n@image latex a.eps "A" width=3cm\ny');
    expect(docsOf(parsed)?.brief).toEqual([t("x y")]);
    expect(complaints('x\n@image latex a.eps "A" width=3cm\ny')).toEqual(["2:5 left-out: The picture a.eps for latex is not shown"]);
  });
});

describe("what is left out", () => {
  it.each([
    ["a @htmlonly <b>\n\n</b> @endhtmlonly b", "1:7 left-out: What is between @htmlonly and @endhtmlonly is not shown"],
    ["a \\dot\ndigraph { a }\n\\enddot b", "1:7 left-out: What is between @dot and @enddot is not shown"],
    ["a @startuml\nx\n@enduml b", "1:7 left-out: What is between @startuml and @enduml is not shown"],
    ["a @dotfile a.dot \"A\"\nb", "1:7 left-out: @dotfile is not shown"],
  ])("%s", (source, message) => {
    const parsed = parse(source);
    expect(JSON.stringify(docsOf(parsed)?.brief)).toMatch(/^\[\{"type":"text","text":"a\s+b"\}\]$/);
    expect(complaints(source)).toEqual([message]);
  });

  it("but not without its end", () => {
    expect(complaints("a @htmlonly b")).toEqual(["1:7 malformed-command: @htmlonly needs an @endhtmlonly"]);
    expect(docsOf(parse("a @htmlonly b"))?.brief).toEqual([t("a "), unknown("@htmlonly"), t(" b")]);
  });
});

it("@relates names the classes of a function", () => {
  const entriesOf = (source: string) => parse(source).entries.map((entry) => (entry as DocsEntry).relates.map(({ name, line, column }) => [name, line, column]));
  expect(entriesOf("Adds.\n@relates a::Box<T>\n@relatesalso Other")).toEqual([[["a::Box<T>", 2, 5], ["Other", 3, 5]]]);
  // Without any text, too.
  expect(entriesOf("@related Box")).toEqual([[["Box", 1, 5]]]);
  expect(entriesOf("@relatedalso Box")).toEqual([[["Box", 1, 5]]]);
});

it("reports each command whose end is missing", () => {
  const { problems } = parse("@f$ a @f$b @f$ c");
  expect(problems.map(({ rule }) => rule)).toEqual(["malformed-command"]);
  expect(parse("@f[ a\n@f[ b").problems.map(({ rule }) => rule)).toEqual(["malformed-command", "malformed-command"]);
});
