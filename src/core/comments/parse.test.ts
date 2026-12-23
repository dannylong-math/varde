import { describe, expect, it } from "vitest";
import type { Block, Inline, SymbolRef } from "../model.ts";
import { type DocsEntry, parseComment, type ParsedComment, type ParseOptions } from "./parse.ts";
import { type DocComment, scanComments } from "./scan.ts";

// Every expected result is worked out by reading the comment. "Doxygen:" marks a rule that was checked by running
// Doxygen 1.18.0, or a deliberate difference from it.

const OPTIONS: ParseOptions = { units: { enabled: true, extraSymbols: [] } };

function parse(source: string, options = OPTIONS): ParsedComment {
  const comments = scanComments("a.hpp", source);
  expect(comments).toHaveLength(1);
  return parseComment(comments[0] as DocComment, options);
}

/** The only entry of a comment without problems. */
function read(source: string, options = OPTIONS): DocsEntry {
  const { entries, problems } = parse(source, options);
  expect(problems).toEqual([]);
  expect(entries).toHaveLength(1);
  return entries[0] as DocsEntry;
}

/** Writes each line as `/// line`. */
const lines = (...text: string[]) => text.map((line) => `/// ${line}`).join("\n");
/** The brief and the body. */
const text = (...source: string[]) => {
  const { docs } = read(lines(...source));
  return [docs?.brief, docs?.body];
};
/** The blocks after an empty brief, for texts that start with something else than a paragraph. */
const body = (...source: string[]) => read(lines("Brief.", "", ...source)).docs?.body;
const complaints = (...source: string[]) =>
  parse(lines(...source)).problems.map(({ rule, line, column, message }) => `${line}:${column} ${rule}: ${message}`);

// Short names for the parts of the model.
const t = (value: string): Inline => ({ type: "text", text: value });
const p = (...children: (string | Inline)[]): Block =>
  ({ type: "paragraph", children: children.map((child) => (typeof child === "string" ? t(child) : child)) });
const ref = (query: string): SymbolRef => ({ query, target: null, status: "pending" });
const c = (value: string, query: string | null = null): Inline => ({ type: "code", text: value, ref: query === null ? null : ref(query) });
const m = (tex: string): Inline => ({ type: "math", tex });
const code = (value: string, lang = "cpp"): Block => ({ type: "code", lang, text: value });
const list = (...items: Block[][]): Block => ({ type: "list", ordered: false, start: 1, items });
const note = (...children: Block[]): Block => ({ type: "note", kind: "note", title: null, children });
const unknown = (value: string): Inline => ({ type: "unknown-command", text: value });

describe("a whole comment", () => {
  it("reads a function of Fugacity", () => {
    const { target, docs, groups, copies, internal, measured, joinedToGroup, range } = read(
      [
        "///",
        "/// Concentration derivative",
        "/// \\f$(\\partial s/\\partial c)_{T,\\boldsymbol{x}}\\f$ [J m^3/(mol^2 K)].",
        "///",
        "/// \\param eos The equation of state.",
        "/// \\param c Molar concentration [mol/m^3].",
        "/// \\param x Mole fractions [-]. Held constant in the derivative.",
        "/// \\return Concentration derivative of molar entropy [J m^3/(mol^2 K)].",
        "/// \\pre `T > 0`.",
        "/// \\pre `x.size() == eos.size()`",
        "///",
        "/// \\ingroup core",
      ].join("\n"),
    );
    const factors = [{ symbol: "J", power: 1 }, { symbol: "m", power: 3 }, { symbol: "mol", power: -2 }, { symbol: "K", power: -1 }];
    const formula = m("(\\partial s/\\partial c)_{T,\\boldsymbol{x}}");
    expect(target).toEqual({ kind: "declaration" });
    expect(docs).toEqual({
      brief: [t("Concentration derivative "), formula, t(" [J m^3/(mol^2 K)].")],
      body: [
        { type: "note", kind: "pre", title: null, children: [p(c("T > 0"), ".")] },
        { type: "note", kind: "pre", title: null, children: [p(c("x.size() == eos.size()"))] },
      ],
      params: [
        { names: ["eos"], direction: null, description: [p("The equation of state.")], unit: null, line: 5 },
        {
          names: ["c"], direction: null, description: [p("Molar concentration.")], line: 6,
          unit: { source: "mol/m^3", factors: [{ symbol: "mol", power: 1 }, { symbol: "m", power: -3 }] },
        },
        // Not at the very end, so it stays in the text.
        { names: ["x"], direction: null, description: [p("Mole fractions [-]. Held constant in the derivative.")], unit: null, line: 7 },
      ],
      tparams: [],
      returns: { description: [p("Concentration derivative of molar entropy.")], unit: { source: "J m^3/(mol^2 K)", factors } },
      retvals: [],
      throws: [],
      unit: null,
      range: { file: "a.hpp", start: 0, end: expect.any(Number), line: 1, column: 1, endLine: 12 },
    });
    // Only used when the comment turns out to document a variable or a field.
    expect(measured).toEqual({
      brief: [t("Concentration derivative "), formula, t(".")],
      unit: { source: "J m^3/(mol^2 K)", factors },
    });
    expect(groups).toEqual([{ id: "core", offset: expect.any(Number), line: 12, column: 5 }]);
    expect([copies, internal, joinedToGroup]).toEqual([[], null, false]);
    expect(range).toMatchObject({ line: 2, column: 5, endLine: 12 });
  });

  it("reads nothing in an empty comment", () => {
    expect(parse("///")).toMatchObject({ entries: [], problems: [] });
    expect(parse("/** */")).toMatchObject({ entries: [], problems: [] });
  });
});

describe("brief and details", () => {
  it.each<[string, string[], unknown]>([
    ["the first paragraph is the brief", ["One", "two.", "", "Three.", "", "Four."], [[t("One two.")], [p("Three."), p("Four.")]]],
    ["with @brief", ["@brief One", "two.", "", "Three."], [[t("One two.")], [p("Three.")]]],
    ["with \\brief", ["\\brief One."], [[t("One.")], []]],
    // Doxygen: all of the following. The text before is part of the details.
    ["text before @brief", ["Zero.", "@brief One.", "", "Two."], [[t("One.")], [p("Zero."), p("Two.")]]],
    ["a second @brief", ["@brief One.", "@brief Two."], [[t("One.")], [p("Two.")]]],
    ["an empty @brief", ["@brief", "", "One.", "", "Two."], [[t("One.")], [p("Two.")]]],
    ["@brief with @details", ["@brief One.", "@details Two.", "", "Three."], [[t("One.")], [p("Two."), p("Three.")]]],
    ["only @details", ["@details One.", "", "Two."], [[], [p("One."), p("Two.")]]],
    ["a command first", ["@note One.", "", "Two."], [[], [{ type: "note", kind: "note", title: null, children: [p("One.")] }, p("Two.")]]],
    ["a heading first", ["# One", "Two."], [[], [{ type: "heading", level: 1, children: [t("One")] }, p("Two.")]]],
    ["a list as @brief", ["@brief", "- One"], [[], [list([p("One")])]]],
    ["a formula in the brief", ["One \\f[ x \\f] two.", "", "Three."], [[t("One")], [{ type: "math", tex: "x" }, p("two."), p("Three.")]]],
    ["a formula in @brief", ["@brief One \\f[ x \\f] two.", "", "Three."], [[t("One")], [{ type: "math", tex: "x" }, p("two."), p("Three.")]]],
    // Doxygen makes the anchor the brief.
    ["an anchor first", ["@anchor a", "", "One."], [[t("One.")], [p({ type: "anchor", id: "a" })]]],
    ["two anchors first", ["@anchor a @anchor b", "", "One."], [[t("One.")], [p({ type: "anchor", id: "a" }, " ", { type: "anchor", id: "b" })]]],
    ["an anchor in the first paragraph", ["@anchor a", "One."], [[{ type: "anchor", id: "a" }, t(" One.")], []]],
    ["@ingroup first", ["@ingroup a", "", "One."], [[t("One.")], []]],
    // Doxygen: a command about the comment ends the paragraph.
    ["@ingroup between", ["One", "@ingroup a", "two"], [[t("One")], [p("two")]]],
    // Doxygen makes this a list.
    ["a dash after @brief", ["@brief - One"], [[t("- One")], []]],
    ["an indented list after @brief", ["@brief One.", "", "  - a", "  - b"], [[t("One.")], [list([p("a")], [p("b")])]]],
    ["indented text after a command", ["One", "@ingroup a", "     two"], [[t("One")], [p("two")]]],
  ])("%s", (_, source, expected) => {
    expect(text(...source)).toEqual(expected);
  });
});

describe("parameters", () => {
  const params = (...source: string[]) => read(lines(...source)).docs?.params;

  it("reads names, directions and lines", () => {
    expect(
      params(
        "@param[in] a A", "@param [out] b B", "@param[in,out] c C", "@param[ in, out ]d", "@param[inout] e", "@param x, y Both",
        "@param x,y Both", "@param ... Rest",
      ),
    ).toEqual([
      { names: ["a"], direction: "in", description: [p("A")], unit: null, line: 1 },
      { names: ["b"], direction: "out", description: [p("B")], unit: null, line: 2 },
      { names: ["c"], direction: "in,out", description: [p("C")], unit: null, line: 3 },
      { names: ["d"], direction: "in,out", description: [], unit: null, line: 4 },
      { names: ["e"], direction: "in,out", description: [], unit: null, line: 5 },
      { names: ["x", "y"], direction: null, description: [p("Both")], unit: null, line: 6 },
      { names: ["x", "y"], direction: null, description: [p("Both")], unit: null, line: 7 },
      { names: ["..."], direction: null, description: [p("Rest")], unit: null, line: 8 },
    ]);
  });

  // Doxygen: the same.
  it("reads no colon after a name", () => {
    expect(params("@param x: a", "@param y, z : b")).toMatchObject([{ names: ["x"], description: [p("a")] }, { names: ["y", "z"], description: [p(": b")] }]);
    expect(read(lines("@retval 0: a", "@retval \"b c\" d", "@throws std::bad_alloc: e")).docs).toMatchObject({
      retvals: [{ value: "0", description: [p("a")] }, { value: "\"b c\"", description: [p("d")] }],
      throws: [{ type: "std::bad_alloc", ref: ref("std::bad_alloc"), description: [p("e")] }],
    });
  });

  it("reads template parameters", () => {
    expect(read(lines("@tparam N Component count, or `std::dynamic_extent`.")).docs?.tparams).toEqual([
      { names: ["N"], direction: null, description: [p("Component count, or ", c("std::dynamic_extent", "std::dynamic_extent"), ".")], unit: null, line: 1 },
    ]);
  });

  /** The description of `x` and the body. */
  const parts = (...source: string[]) => {
    const { docs } = read(lines(...source));
    return [docs?.params[0]?.description, docs?.body];
  };

  // Doxygen: where the text of a command ends.
  it.each<[string, string[], unknown]>([
    ["at a blank line", ["@param x a", "b", "", "c"], [[p("a b")], [p("c")]]],
    ["at once", ["@param x", "", "c"], [[], [p("c")]]],
    ["at a command in the same line", ["@param x a @note b"], [[p("a")], [{ type: "note", kind: "note", title: null, children: [p("b")] }]]],
    ["at a heading", ["@param x a", "# b", "c"], [[p("a")], [{ type: "heading", level: 1, children: [t("b")] }, p("c")]]],
    ["text on the next line", ["@param x", "  a"], [[p("a")], []]],
    ["a list directly below", ["@param x a", "- b", "- c", "", "d"], [[p("a"), list([p("b")], [p("c")])], [p("d")]]],
    ["a list below, indented", ["@param x a:", "         - b", "         - c"], [[p("a:"), list([p("b")], [p("c")])], []]],
    ["a list on the next line, nested", ["@param x", "    - b", "      - c"], [[list([p("b"), list([p("c")])])], []]],
    ["a list with blank lines", ["@param x", "- b", "", "- c", "", "  d", "", "e"], [[list([p("b")], [p("c"), p("d")])], [p("e")]]],
    ["a list, then blank lines", ["@param x", "- b", "", ""], [[list([p("b")])], []]],
    ["a list after a blank line", ["@param x a", "", "- b"], [[p("a")], [list([p("b")])]]],
    ["code with blank lines", ["@param x a", "@code", "b", "", "c", "@endcode", "d", "", "e"], [[p("a"), code("b\n\nc"), p("d")], [p("e")]]],
    ["a fence with blank lines", ["@param x a", "```py", "b", "", "c", "```", "", "e"], [[p("a"), code("b\n\nc", "py")], [p("e")]]],
    ["a formula with blank lines", ["@param x a", "\\f[", "", "b", "", "\\f]"], [[p("a"), { type: "math", tex: "b" }], []]],
    // Doxygen: Markdown blocks start on a line of their own.
    ["a dash after the name", ["@param x - a", "- b"], [[p("- a"), list([p("b")])], []]],
    ["a number after the name", ["@param x 1. a"], [[p("1. a")], []]],
    ["a # and _ after the name", ["@param x # _a_"], [[p("# ", { type: "emphasis", children: [t("a")] })], []]],
    ["a quote", ["@param x a", "> b"], [[p("a"), { type: "quote", children: [p("b")] }], []]],
    // Doxygen adds this code to the parameter.
    ["indented text after a blank line", ["@param x a", "", "      b"], [[p("a")], [code("  b", "")]]],
  ])("ends the text: %s", (_, source, expected) => {
    expect(parts(...source)).toEqual(expected);
  });
});

describe("results and exceptions", () => {
  it("reads @return, @retval and @throws", () => {
    const docs = read(lines("@return a", "@retval nullptr b", "@retval -1", "@throws std::runtime_error c", "@return d [K]")).docs;
    expect(docs).toMatchObject({
      brief: [],
      returns: { description: [p("a"), p("d")], unit: { source: "K" } },
      retvals: [{ value: "nullptr", description: [p("b")] }, { value: "-1", description: [] }],
      throws: [{ type: "std::runtime_error", ref: ref("std::runtime_error"), description: [p("c")] }],
    });
  });

  it("keeps a second unit in the text", () => {
    expect(read(lines("@return Temperature [K].", "@return Pressure [Pa].")).docs?.returns).toEqual({
      description: [p("Temperature."), p("Pressure [Pa].")], unit: { source: "K", factors: [{ symbol: "K", power: 1 }] },
    });
  });

  // SPEC.md section 14. Doxygen: the same.
  it("adds @code and @snippet directly below @return to the return text", () => {
    const snippet = { type: "snippet", file: "a.cpp", tag: "b", lang: "cpp", text: null };
    expect(read(lines("@return a", "@code", "b", "@endcode")).docs).toMatchObject({ returns: { description: [p("a"), code("b")] }, body: [] });
    expect(read(lines("@return a", "@snippet a.cpp b")).docs).toMatchObject({ returns: { description: [p("a"), snippet] }, body: [] });
    expect(read(lines("@return a", "", "@snippet a.cpp b")).docs).toMatchObject({ returns: { description: [p("a")] }, body: [snippet] });
  });
});

describe("notes and conditions", () => {
  it.each(["note", "warning", "attention", "remark", "deprecated", "since", "todo", "pre", "post", "invariant"] as const)(
    "reads @%s",
    (kind) => {
      expect(body(`@${kind} One`, "two.", "", `\\${kind} Three.`, "", "Four.")).toEqual([
        { type: "note", kind, title: null, children: [p("One two.")] },
        { type: "note", kind, title: null, children: [p("Three.")] },
        p("Four."),
      ]);
    },
  );

  it("reads @par with and without a title", () => {
    expect(body("@par A *title* with @c code and [K]", "One.", "@par", "Two.", "@par 1. three")).toEqual([
      {
        type: "note", kind: "par", children: [p("One.")],
        title: [t("A "), { type: "emphasis", children: [t("title")] }, t(" with "), c("code", "code"), t(" and [K]")],
      },
      { type: "note", kind: "par", title: null, children: [p("Two.")] },
      { type: "note", kind: "par", title: [t("1. three")], children: [] },
    ]);
    const title = (source: string) => (body(source)?.[0] as Extract<Block, { type: "note" }>).title;
    expect(title("@par _Title_ #")).toEqual([{ type: "emphasis", children: [t("Title")] }, t(" #")]);
    expect(title("@par a \\f[ x \\f] `b`")).toEqual([t("a "), m("x"), t(" "), c("b", "b")]);
  });

  it("reads headings with an id, which end what comes before them", () => {
    const heading = (level: number, id: string, title: string, ...children: Inline[]): Block => ({ type: "heading", level, children: [{ type: "anchor", id, title }, ...children] });
    const read = parse(lines(
      "@param a Text", "@section one The *first* `f::a`", "One.", "@subsection two", "@paragraph three 3", "@subparagraph four 4", "@subsubparagraph five 5",
      "@section", "@tableofcontents{HTML:2}",
    ));
    expect(read.entries).toMatchObject([{ docs: {
      brief: [], params: [{ description: [p("Text")] }],
      body: [
        heading(1, "one", "The first f::a", t("The "), { type: "emphasis", children: [t("first")] }, t(" "), c("f::a", "f::a")), p("One."), heading(2, "two", "two", t("two")),
        heading(4, "three", "3", t("3")), heading(5, "four", "4", t("4")), heading(6, "five", "5", t("5")), p({ type: "unknown-command", text: "@section" }),
      ],
    } }]);
    expect(read.problems.map(({ message }) => message)).toEqual(["@section needs a name before its title"]);
  });

  it("keeps anchors in HTML, and does not take a C++ name for an address", () => {
    const term: Inline = { type: "strong", children: [{ type: "anchor", id: "a" }, t(" "), c("b", "b")] };
    expect(body("<dl>", "<dt>@anchor a @c b</dt>", "</dl>")).toEqual([{ type: "list", ordered: false, start: 1, items: [[p(term)]] }]);
    expect(body("<foo>", "@anchor a @c b", "</foo>")).toEqual([p("<foo> ", { type: "anchor", id: "a" }, " ", c("b", "b"), " </foo>")]);
    expect(body("vector<std::string> and <https://example.org>")).toEqual([p("vector<std::string> and ", { type: "link", url: "https://example.org", title: null, children: [t("https://example.org")] })]);
  });

  it.each(["<b>@anchor a</b>", "@anchor a<br>b", "<ul><li>@anchor a</li></ul>"])("takes the name before a tag: %s", (source) => {
    expect(JSON.stringify(read(lines(source)).docs)).toContain('{"type":"anchor","id":"a"}');
  });

  it("ends at a blank line inside a list of HTML that is around it", () => {
    const see: Block = { type: "note", kind: "see", title: null, children: [p({ type: "symbol", ref: { ...ref("calc"), isPlain: true }, children: [t("calc")] })] };
    const terms = (...items: Block[][]): Block => ({ type: "list", ordered: false, start: 1, items });
    const term = (name: string) => p({ type: "strong", children: [t(name)] });
    expect(body("<dl>", "<dt>T</dt>", "<dd>one", "", "@see calc", "", "</dd>", "<dt>U</dt>", "<dd>steel, wood, stone</dd>", "</dl>"))
      .toEqual([terms([term("T"), p("one")]), see, terms([term("U"), p("steel, wood, stone")])]);
  });

  it("goes on after a blank line in a list of HTML of its own, also inside another", () => {
    const list = (...items: Block[][]): Block => ({ type: "list", ordered: false, start: 1, items });
    const note = (...children: Block[]): Block => ({ type: "note", kind: "note", title: null, children });
    expect(body("<ul><li>a", "@note b <ul><li>c", "", "d</li></ul>", "", "</li><li>e</li></ul>"))
      .toEqual([list([p("a")]), note(p("b"), list([p("c"), p("d")])), list([p("e")])]);
  });

  it("finds symbols in @see", () => {
    const symbol = (name: string): Inline => ({ type: "symbol", ref: { ...ref(name), isPlain: true }, children: [t(name)] });
    const see = (source: string) => (body(`@see ${source}`)?.[0] as Extract<Block, { type: "note" }>).children;
    expect(see("calc, a::B, f(int, double).")).toEqual([p(symbol("calc"), ", ", symbol("a::B"), ", ", symbol("f(int, double)"), ".")]);
    expect(see("the guide, B<int>, [here](x.md)")).toEqual([
      p("the guide, ", symbol("B<int>"), ", ", { type: "link", url: "x.md", title: null, children: [t("here")] }),
    ]);
    expect(see("@ref a::B \"B\" and `C`, 1.5")).toEqual([
      p({ type: "symbol", ref: ref("a::B"), children: [t("B")] }, " and ", c("C", "C"), ", 1.5"),
    ]);
    expect(see("operator<<, a::operator->, x < y")).toEqual([p(symbol("operator<<"), ", ", symbol("a::operator->"), ", x < y")]);
    expect(see("")).toEqual([]);
  });
});

describe("formulas", () => {
  it.each<[string, unknown]>([
    ["a \\f$x_1 * y_1 * z\\f$ b", [t("a "), m("x_1 * y_1 * z"), t(" b")]],
    ["*a \\f$x\\f$*", [{ type: "emphasis", children: [t("a "), m("x")] }]],
    ["@f$ `x` @f$", [m("`x`")]],
    ["(\\f$x\\f$)\\f$y\\f$th", [t("("), m("x"), t(")"), m("y"), t("th")]],
    ["[\\f$x\\f$](u)", [{ type: "link", url: "u", title: null, children: [m("x")] }]],
    ["\\f$[a, b]\\f$ \\f$<c>\\f$ \\f$@d\\f$", [m("[a, b]"), t(" "), m("<c>"), t(" "), m("@d")]],
    // Doxygen has no `$` formulas either.
    ["$x$ costs 5$", [t("$x$ costs 5$")]],
  ])("in the text: %s", (source, expected) => {
    expect(text(source)).toEqual([expected, []]);
  });

  it("keeps the lines of a formula", () => {
    expect(text("a \\f$x", "  y\\f$")).toEqual([[t("a "), m("x\n  y")], []]);
    expect(body("\\f[", "", "a \\\\", "  - b", "", "\\f]")).toEqual([{ type: "math", tex: "a \\\\\n  - b" }]);
  });

  it("reads environments", () => {
    expect(body("\\f{eqnarray*}{", "a &= b", "\\f}")).toEqual([{ type: "math", tex: "\\begin{darray}{rcl}\na &= b\n\\end{darray}" }]);
    expect(body("@f{align} a @f}")).toEqual([{ type: "math", tex: "\\begin{align}\na\n\\end{align}" }]);
  });

  it("splits paragraphs at displayed formulas, but not titles and tables", () => {
    const block: Block = { type: "math", tex: "x" };
    expect(body("a", "\\f[ x \\f]", "b")).toEqual([p("a"), block, p("b")]);
    expect(body("- a", "\\f[ x \\f]")).toEqual([list([p("a"), block])]);
    expect(body("# a \\f[ x \\f]")).toEqual([{ type: "heading", level: 1, children: [t("a "), m("x")] }]);
    expect(body("|a|b|", "|-|:-:|", "|\\f$|x|\\f$|c|")).toEqual([
      { type: "table", align: [null, "center"], header: [[t("a")], [t("b")]], rows: [[[m("|x|")], [t("c")]]] },
    ]);
  });
});

describe("code", () => {
  it.each<[string, string[], Block[]]>([
    ["@code", ["@code", "int a;", "  b", "@endcode"], [code("int a;\n  b")]],
    ["@code with a language", ["\\code{.py}", "a", "\\endcode"], [code("a", "py")]],
    ["blank lines around the code", ["\\code{.cpp}", "", "a", "", "b", "", "", "\\endcode"], [code("a\n\nb")]],
    ["shared indentation", ["  @code", "    a", "", "      b", "  @endcode"], [code("a\n\n  b")]],
    ["code in a line", ["a @code b; @endcode c"], [p("a"), code("b;"), p("c")]],
    ["no code", ["@code @endcode"], [code("")]],
    ["commands and Markdown in code", ["@code", "@param x *a* `b` ``` \\f$ <c>", "@endcodes", "@endcode"], [code("@param x *a* `b` ``` \\f$ <c>\n@endcodes")]],
    ["@verbatim", ["@verbatim", "  a @note *b*", "@endverbatim"], [{ type: "verbatim", text: "a @note *b*" }]],
    ["a fence", ["```cpp", "@param x \\f$", "", "  a", "```", "b"], [code("@param x \\f$\n\n  a"), p("b")]],
    ["a fence with braces", ["~~~{.sh}", "a", "```", "~~~"], [code("a\n```", "sh")]],
    ["a fence without a language", ["````", "```", "````"], [code("```", "")]],
    ["a fence in a list", ["- a", "  ```", "  @note", "  ```"], [list([p("a"), code("@note", "")])]],
    // The first line's indentation counts, wherever the text starts.
    ["an indented list after a section", ["@note a", "", "  - b", "  - c", "    - d"], [note(p("a")), list([p("b")], [p("c"), list([p("d")])])]],
    // Doxygen: the same.
    ["indented code", ["    @note a", "", "    \\f$ b", "", "c"], [code("@note a\n\n\\f$ b", ""), p("c")]],
    ["@code in indented code", ["    @code", "    a", "    @endcode"], [code("@code\na\n@endcode", "")]],
    ["indented text in a list", ["- a", "", "    b @c c"], [list([p("a"), p("b ", c("c", "c"))])]],
    ["@snippet", ["@snippet dir/a.hpp some tag", "@snippet b.py"], [
      { type: "snippet", file: "dir/a.hpp", tag: "some tag", lang: "cpp", text: null },
      { type: "snippet", file: "b.py", tag: null, lang: "py", text: null },
    ]],
    ["@snippet of a file without extension", ["@snippet Makefile"], [{ type: "snippet", file: "Makefile", tag: null, lang: "", text: null }]],
    ["blocks where there is no place for them", ["# a @code b @endcode @verbatim c @endverbatim @snippet d e"], [
      { type: "heading", level: 1, children: [t("a "), c("b"), t(" "), c("c"), t(" "), unknown("@snippet d e")] },
    ]],
  ])("%s", (_, source, expected) => {
    expect(body(...source)).toEqual(expected);
  });

  it.each<[string, Inline[]]>([
    ["`@note *a* \\f$`", [c("@note *a* \\f$")]],
    ["`` a ` @note ``", [c("a ` @note")]],
    ["`f(int)` `a::B<int>` `~B` `operator==` `a + b`", [
      c("f(int)", "f(int)"), t(" "), c("a::B<int>", "a::B<int>"), t(" "), c("~B", "~B"), t(" "), c("operator==", "operator=="), t(" "), c("a + b"),
    ]],
    ["not `closed @c a", [t("not `closed "), c("a", "a")]],
    ["\\`@c a`", [t("`"), c("a`")]],
    // Doxygen: a full stop or a comma after the word is not part of it.
    ["@c a::b. @c c, (@c d) @c f(int, double)!", [
      c("a::b", "a::b"), t(". "), c("c", "c"), t(", ("), c("d", "d"), t(") "), c("f(int, double)", "f(int, double)"), t("!"),
    ]],
    ["@c \"a b\" @c ... @c -1 @c x's", [c("\"a b\""), t(" "), c("..."), t(" "), c("-1"), t(" "), c("x's")]],
    ["@c true/@c false @c a-\\c b.", [c("true", "true"), t("/"), c("false", "false"), t(" "), c("a", "a"), t("-"), c("b", "b"), t(".")]],
    // Doxygen: marks around a command are not part of its word.
    ["[@c a] \"@c b\" *@c c* **e @c d**, [@ref e] @c x[0]", [
      t("["), c("a", "a"), t("] \""), c("b", "b"), t("\" "), { type: "emphasis", children: [c("c", "c")] }, t(" "),
      { type: "strong", children: [t("e "), c("d", "d")] }, t(", ["), { type: "symbol", ref: ref("e"), children: [t("e")] }, t("] "), c("x[0]"),
    ]],
    ["@c std::pair<int, A<int, B>> x, @c a < b, @c | @c char* @c @c x", [
      c("std::pair<int, A<int, B>>"), t(" x, "), c("a", "a"), t(" < b, "), c("|"), t(" "), c("char*"), t(" "), c("@c"), t(" x"),
    ]],
    // Doxygen: the same.
    ["*a, @c char* b __@c c__ _@c d_ @c e_", [
      t("*a, "), c("char*"), t(" b "), { type: "strong", children: [c("c", "c")] }, t(" "), { type: "emphasis", children: [c("d", "d")] }, t(" "), c("e_", "e_"),
    ]],
    // The name of a parameter is never a link.
    ["\\p a and \\p b.", [c("a"), t(" and "), c("b"), t(".")]],
  ])("in the text: %s", (source, expected) => {
    expect(text(source)).toEqual([expected, []]);
  });

  it("goes on in the next line", () => {
    expect(text("`a", "@note` @c", "b")).toEqual([[c("a @note"), t(" "), c("b", "b")], []]);
    expect(text("`a", "", "b`")).toEqual([[t("`a")], [p("b`")]]);
  });

  // Doxygen drops or hides the parameter.
  it("does not let a stray ` hide the command in the next line", () => {
    for (const ticks of ["`", "```"]) {
      expect(read(lines(`Uses ${ticks} here.`, `@param[in] x The ${ticks}x${ticks} value.`)).docs).toMatchObject({
        brief: [t(`Uses ${ticks} here.`)], params: [{ names: ["x"], description: [p("The ", c("x", "x"), " value.")] }],
      });
    }
  });
});

describe("structure", () => {
  const targets = (...source: string[]) =>
    parse(lines(...source)).entries.map((entry) => (entry.type === "docs" ? [entry.target, entry.docs?.brief] : entry.type));

  it("reads several groups in one comment, as Fugacity has", () => {
    const { entries, problems } = parse(
      "/**\n * \\defgroup core Core API\n * Core concepts.\n *\n * \\defgroup ideal-models Ideal-gas models\n * Bundled.\n * @ingroup core other\n */",
    );
    expect(problems).toEqual([]);
    expect(entries).toMatchObject([
      {
        target: { kind: "group", command: "defgroup", id: "core", title: "Core API" }, groups: [],
        docs: { brief: [t("Core concepts.")] }, range: { line: 2, column: 4, endLine: 3 },
      },
      {
        target: { kind: "group", command: "defgroup", id: "ideal-models", title: "Ideal-gas models" },
        docs: { brief: [t("Bundled.")] }, range: { line: 5, column: 4, endLine: 7 },
        groups: [{ id: "core", line: 7, column: 4 }, { id: "other", line: 7, column: 4 }],
      },
    ]);
  });

  it.each<[string, string[], unknown]>([
    ["@addtogroup", ["@addtogroup a", "B."], [[{ kind: "group", command: "addtogroup", id: "a", title: "" }, [t("B.")]]]],
    ["@file", ["@file", "A."], [[{ kind: "file", name: null }, [t("A.")]]]],
    ["@file with a name", ["@file a.hpp", "A."], [[{ kind: "file", name: "a.hpp" }, [t("A.")]]]],
    ["@namespace", ["@namespace a::b", "A."], [[{ kind: "namespace", name: "a::b" }, [t("A.")]]]],
    // Doxygen: what comes before belongs to it too.
    ["text before", ["A.", "@name B"], [[{ kind: "name", title: "B" }, [t("A.")]]]],
    ["the end of one block and the start of the next", ["@}", "@name B", "C.", "@{"], ["close", [{ kind: "name", title: "B" }, [t("C.")]], "open"]],
    // Doxygen takes all of the line as the title.
    ["@{ after a title", ["@name A b @{"], [[{ kind: "name", title: "A b" }, undefined], "open"]],
    ["@{ after the name of a group", ["@addtogroup a @{"], [[{ kind: "group", command: "addtogroup", id: "a", title: "" }, undefined], "open"]],
    ["a command after a title", ["@name A x@brief @brief B."], [[{ kind: "name", title: "A x@brief" }, [t("B.")]]]],
    ["a formula after @} in the same line", ["@} \\f$a", "b\\f$"], ["close", [{ kind: "declaration" }, [m("a\nb")]]]],
    ["text after @}", ["@}", "A."], ["close", [{ kind: "declaration" }, [t("A.")]]]],
    ["only @ingroup", ["@ingroup a"], [[{ kind: "declaration" }, undefined]]],
  ])("%s", (_, source, expected) => {
    expect(targets(...source)).toEqual(expected);
  });

  // Doxygen ignores it.
  it("does not take the label of @} for documentation of the next declaration", () => {
    const { entries, problems } = parse(lines("@} // end of A", "@brief B."));
    expect(entries).toMatchObject([{ type: "close" }, { target: { kind: "declaration" }, docs: { brief: [t("B.")] } }]);
    expect(problems).toEqual([
      {
        rule: "orphan-comment", severity: "warning", file: "a.hpp", line: 1, column: 8, message: "\"// end of A\" after @} documents nothing",
        suggestion: "Put it in an ordinary comment, or on a line of its own if it documents what follows",
      },
    ]);
  });

  it("reads group markers in all comment styles", () => {
    for (const source of ["/// @{", "///@{", "//@{", "/** @{ */", "/*@{*/", "/// \\{"]) {
      expect(parse(source)).toMatchObject({ entries: [{ type: "open", line: 1 }], problems: [] });
    }
    expect(parse("//@}")).toMatchObject({ entries: [{ type: "close", line: 1, column: 3, offset: 2 }] });
  });

  // SPEC.md section 4.4. Doxygen adds all of the text to the group.
  it("separates the first function's comment from @{", () => {
    const { entries, problems } = parse(
      lines("@name Pressure", "Pressure and its derivatives.", "@{", "@brief Pressure.", "@param c Concentration", "", "@ingroup core"),
    );
    expect(entries).toMatchObject([
      { target: { kind: "name", title: "Pressure" }, docs: { brief: [t("Pressure and its derivatives.")], params: [] }, joinedToGroup: false },
      { type: "open", line: 3, column: 5 },
      {
        target: { kind: "declaration" }, docs: { brief: [t("Pressure.")], params: [{ names: ["c"] }] }, groups: [{ id: "core" }],
        joinedToGroup: true, range: { line: 4, column: 5, endLine: 7 },
      },
    ]);
    // Only what follows the comment shows whether it is a mistake.
    expect(problems).toEqual([]);
  });

  it("finds no such mistake when nothing or another block follows", () => {
    expect(parse(lines("@{", "", "@}")).problems).toEqual([]);
    expect(parse(lines("@{", "@name A"))).toMatchObject({ problems: [], entries: [{ type: "open" }, { joinedToGroup: false }] });
  });

  it("separates what is internal", () => {
    expect(read(lines("A.", "@internal", "B.", "", "C. @copydetails f", "@internal"))).toMatchObject({
      docs: { brief: [t("A.")], body: [] },
      internal: { docs: { brief: [t("B.")], body: [p("C.")] }, copies: [{ kind: "copydetails", at: 1 }] },
      copies: [],
    });
    expect(read(lines("@internal", "A."))).toMatchObject({ docs: null, internal: { docs: { brief: [t("A.")] } } });
    expect(read(lines("@internal"))).toMatchObject({ docs: null, internal: { docs: null, copies: [] } });
  });

  it("keeps the place of copies", () => {
    expect(read(lines("@copydoc a::f(int, double)"))).toMatchObject({
      docs: null, copies: [{ kind: "copydoc", ref: ref("a::f(int, double)"), at: 0, line: 1, column: 5 }],
    });
    // Doxygen: `const` belongs to the name.
    expect(read(lines("@copydoc a::f(int) const", "@copydetails g const"))).toMatchObject({
      docs: { body: [p("const")] }, copies: [{ ref: ref("a::f(int) const") }, { ref: ref("g") }],
    });
    expect(read(lines("@copybrief f(std::function<void(int)> g) const &", "@copydoc g(int(*)(int(*)(int))) &&"))).toMatchObject({
      docs: null, copies: [{ ref: ref("f(std::function<void(int)> g) const &") }, { ref: ref("g(int(*)(int(*)(int))) &&") }],
    });
    // The brief comes from the copy, so the text after it is not the brief.
    expect(read(lines("@copybrief f", "", "A."))).toMatchObject({ docs: { brief: [], body: [p("A.")] }, copies: [{ kind: "copybrief", at: 0 }] });
    expect(read(lines("A.", "", "B.", "@copydetails f", "C."))).toMatchObject({
      docs: { brief: [t("A.")], body: [p("B."), p("C.")] }, copies: [{ kind: "copydetails", ref: ref("f"), at: 1 }],
    });
    expect(read(lines("@anchor a", "@copydetails f", "", "A."))).toMatchObject({
      docs: { brief: [t("A.")], body: [p({ type: "anchor", id: "a" })] }, copies: [{ at: 1 }],
    });
  });

  it("reads anchors and references", () => {
    const symbol = (name: string, label = name): Inline => ({ type: "symbol", ref: ref(name), children: [t(label)] });
    expect(text("A @anchor b-1 c.")).toEqual([[t("A "), { type: "anchor", id: "b-1" }, t(" c.")], []]);
    // Doxygen: the full stop is not part of the name.
    expect(text("@ref a::b. (@ref f(int, double)) \\ref c \"the *text*\", @ref ideal-models")).toEqual([
      [symbol("a::b"), t(". ("), symbol("f(int, double)"), t(") "), symbol("c", "the *text*"), t(", "), symbol("ideal-models")], [],
    ]);
    // Doxygen: the text may stand on the next line, and Markdown links can point at names.
    expect(text("@ref a", "  \"b", "  c\" [the *d*](@ref e) [f](@ref g \"h\")")).toEqual([
      [
        symbol("a", "b c"), t(" "), { type: "symbol", ref: ref("e"), children: [t("the "), { type: "emphasis", children: [t("d")] }] }, t(" "),
        { type: "link", url: "@ref g \"h\"", title: null, children: [t("f")] },
      ], [],
    ]);
  });
});

describe("Markdown", () => {
  it.each<[string, string[], Block[]]>([
    ["emphasis", ["*a* **b** ~~c~~ __d__"], [
      p({ type: "emphasis", children: [t("a")] }, " ", { type: "strong", children: [t("b")] }, " ", { type: "strikethrough", children: [t("c")] }, " ",
        { type: "strong", children: [t("d")] }),
    ]],
    ["names with underscores", ["calc_pressure_dT and a_b_c"], [p("calc_pressure_dT and a_b_c")]],
    ["links and images", ["[a](u \"t\") ![b](v) ![c](w \"t\") <https://x.org> [d][e]", "", "[e]: z 't'"], [
      p({ type: "link", url: "u", title: "t", children: [t("a")] }, " ", { type: "image", url: "v", alt: "b", title: null }, " ",
        { type: "image", url: "w", alt: "c", title: "t" }, " ", { type: "link", url: "https://x.org", title: null, children: [t("https://x.org")] },
        " ", { type: "link", url: "z", title: "t", children: [t("d")] }),
    ]],
    ["an image by reference", ["![a][b]", "", "[b]: c", "[b]: d"], [p({ type: "image", url: "c", alt: "a", title: null }), p("[b]: d")]],
    ["a table with commands", ["|@c a|@ref b|", "|-|-|", "|@c c|@c d\\|e|"], [
      {
        type: "table", align: [null, null], header: [[c("a", "a")], [{ type: "symbol", ref: ref("b"), children: [t("b")] }]],
        rows: [[[c("c", "c")], [c("d\\|e")]]],
      },
    ]],
    ["a definition without a reference", ["[a]: b"], [p("[a]: b")]],
    ["line breaks", ["a  ", "b\\", "c"], [p("a", { type: "break" }, "b", { type: "break" }, "c")]],
    ["HTML", ["a <b>c</b> <!-- @note --> std::vector<double>", "", "<div>", "d", "</div>"], [
      p("a ", { type: "strong", children: [t("c")] }, " ", { type: "html", html: "<!-- @note -->" }, " std::vector<double>"), p("d"),
    ]],
    ["lists", ["3. a", "4. b", "", "---", "", "- [x] c", "- [ ]  d", "- [x]", "  - e"], [
      { type: "list", ordered: true, start: 3, items: [[p("a")], [p("b")]] },
      { type: "rule" },
      list([p("[x] c")], [p("[ ] d")], [p("[x]"), list([p("e")])]),
    ]],
    ["a table", ["|a|b|", "|:-|-:|", "|c|`d\\|e`|"], [
      { type: "table", align: ["left", "right"], header: [[t("a")], [t("b")]], rows: [[[t("c")], [c("d|e")]]] },
    ]],
    ["no front matter or footnotes", ["[^1] a"], [p("[^1] a")]],
    // `@@` stands for `@` there too.
    ["placeholders in attributes", ["[a](x@@y '@@') ![@@](b) [c](@@)"], [
      p({ type: "link", url: "x@y", title: "@", children: [t("a")] }, " ", { type: "image", url: "b", alt: "@", title: null }, " ",
        { type: "link", url: "@", title: null, children: [t("c")] }),
    ]],
  ])("%s", (_, source, expected) => {
    expect(body(...source)).toEqual(expected);
  });

  // Doxygen: the same.
  it("finds definitions anywhere in the comment", () => {
    const link = (url: string, label: string): Inline => ({ type: "link", url, title: null, children: [t(label)] });
    expect(read(lines("A [b] [c][D  e].", "@param x [b], [f]", "", "[b]: u@@v", "[d E]: w", "[b]: again", "[g]: unused")).docs).toMatchObject({
      brief: [t("A "), link("u@v", "b"), t(" "), link("w", "c"), t(".")],
      params: [{ description: [p(link("u@v", "b"), ", [f]")] }],
      body: [p("[b]: again"), p("[g]: unused")],
    });
    // The definition itself stands in another section, and in a quote.
    expect(read(lines("A [b].", "@note c", "> [b]:", ">   u", "", "```", "[b]", "```")).docs).toMatchObject({
      brief: [t("A "), link("u", "b"), t(".")], body: [note(p("c"), { type: "quote", children: [] }), code("[b]", "")],
    });
  });

  it("does not take a rule at the start for front matter", () => {
    expect(text("---", "a: b", "---")).toEqual([[], [{ type: "rule" }, { type: "heading", level: 2, children: [t("a: b")] }]]);
  });

  it("keeps characters that it uses itself or that Sätteri would change", () => {
    expect(text("\uE000 \uFEFFa \\f$x\\f$ \uE0010\uE001 \uD800")).toEqual([[t("\uE000 \uFEFFa "), m("x"), t(" \uE0010\uE001 \uD800")], []]);
  });
});

describe("what is not a command", () => {
  it.each([
    ["me@example.com and a.b@note.org", "me@example.com and a.b@note.org"],
    ["C:\\dir\\new and ..\\param\\x", "C:\\dir\\new and ..\\param\\x"],
    ["C:\\file x, ..\\name y and a/@file.", "C:\\file x, ..\\name y and a/@file."],
    ["x@note y@param", "x@note y@param"],
    ["\\\\param \\@note @@note", "\\param @note @note"],
    ["a @ b, @1 and \\ c", "a @ b, @1 and \\ c"],
    ["snake_@param", "snake_@param"],
  ])("%s", (source, expected) => {
    const { docs } = read(lines(source));
    const plain = (inlines: Inline[] = []): string =>
      inlines.map((inline) => ("text" in inline ? inline.text : "children" in inline ? plain(inline.children) : "")).join("");
    expect(plain(docs?.brief)).toBe(expected);
    expect(docs?.body).toEqual([]);
  });
});

describe("commands after punctuation", () => {
  // Doxygen: the same.
  it("reads them when a space follows", () => {
    expect(body("A.@note b", "", "(see:\\c c)")).toEqual([p("A."), note(p("b")), p("(see:", c("c", "c"), ")")]);
  });
});

describe("mistakes", () => {
  /** When the parser has no better idea. */
  const PLAIN = "Correct the name, or put it in backticks if it is only text";

  it("shows unknown commands as written, and reports them", () => {
    const { entries, problems } = parse(lines("A \\alpha{x} *b @foo*", "@retrun c"));
    expect(entries).toMatchObject([
      { docs: { brief: [t("A "), unknown("\\alpha"), t("{x} "), { type: "emphasis", children: [t("b "), unknown("@foo")] }, t(" "), unknown("@retrun"), t(" c")] } },
    ]);
    expect(problems).toEqual([
      { rule: "unknown-command", severity: "warning", file: "a.hpp", line: 1, column: 7, message: "Unknown command \\alpha", suggestion: PLAIN },
      { rule: "unknown-command", severity: "warning", file: "a.hpp", line: 1, column: 20, message: "Unknown command @foo", suggestion: PLAIN },
      { rule: "unknown-command", severity: "warning", file: "a.hpp", line: 2, column: 5, message: "Unknown command @retrun", suggestion: "Write @return" },
    ]);
  });

  describe("dollars, which are no formulas", () => {
    const inDollars = (text: string) => {
      const { entries, problems } = parse(lines(text));
      return [entries.map((entry) => (entry.type === "docs" ? entry.docs?.brief : entry.type)), problems.map(({ rule, line, column, suggestion }) => [rule, line, column, suggestion])];
    };
    const [inline, block] = ["\\f$ ... \\f$", "\\f[ ... \\f]"].map((form) => `Write ${form}, or set \`comments.dollars\` to true in the configuration`);

    it.each([
      ["The set $\\{a\\}$ here.", [t("The set "), unknown("$\\{a\\}$"), t(" here.")], 13, inline],
      ["A $x$ and $\\frac{a}{b} \\in \\{1\\}$", [t("A $x$ and "), unknown("$\\frac{a}{b} \\in \\{1\\}$")], 15, inline],
      ["Go $$\\{a\\}$$", [t("Go "), unknown("$$\\{a\\}$$")], 8, block],
      // What Markdown takes as an escape is part of the formula.
      ["Set $\\|x\\| \\in \\{a\\}$", [t("Set "), unknown("$\\|x\\| \\in \\{a\\}$")], 9, inline],
      // A price is not the start of it.
      ["Costs $5 for each of $\\{a, b\\}$", [t("Costs $5 for each of "), unknown("$\\{a, b\\}$")], 26, inline],
    ])("explains %s", (text, brief, column, suggestion) => {
      expect(inDollars(text)).toEqual([[brief], [["malformed-command", 1, column, suggestion]]]);
    });

    it("also over two lines, and for each formula", () => {
      expect(inDollars("$\\{a,\n/// b\\}$ $\\{c\\}$")).toEqual([
        [[unknown("$\\{a, b\\}$"), t(" "), unknown("$\\{c\\}$")]], [["malformed-command", 1, 5, inline], ["malformed-command", 2, 10, inline]],
      ]);
    });

    it.each([
      "\\{ a \\}", "Costs $5 \\{ or $6 \\}", "$a \\{\n///\n/// b$ \\}", "$a \\{ b \\f$x\\f$ \\}", "$a \\{ $$b \\}", "$x$\\{ a$ \\}", "$a @{ b$ @}",
      "$a \\{ b\n/// @note c$ \\}",
    ])("leaves the groups in %s", (text) => {
      const { entries, problems } = parse(lines(text));
      expect(entries.map(({ type }) => type)).toEqual(expect.arrayContaining(["open", "close"]));
      expect(problems.filter(({ message }) => message.includes("formula in documentation"))).toEqual([]);
    });
  });

  it.each([
    ["@code{.sh}", "@endcode"], ["```", "```"], ["~~~", "~~~"], ["@verbatim", "@endverbatim"],
  ])("does not look for the end of a formula in the code after %s", (start, end) => {
    const { entries, problems } = parse(lines("Sets $HOME to \\path first:", start, 'echo "$HOME"', end));
    expect(problems.map(({ message }) => message)).toEqual(["Unknown command \\path"]);
    expect(JSON.stringify(entries)).toContain('echo \\"$HOME\\"');
  });

  it("does not take a dollar in backticks for the end of a formula", () => {
    expect(parse(lines("Sets $HOME to \\path as in `$a$`")).problems.map(({ message }) => message)).toEqual(["Unknown command \\path"]);
  });

  it("says of Doxygen's other commands that they are not supported, and what to write instead", () => {
    const { problems } = parse(lines("The \\link one, \\weakgroup two, @fn three and @return five."));
    expect(problems.map(({ rule, message, suggestion }) => [rule, message, suggestion])).toEqual([
      ["unknown-command", "varde does not support \\link", "Write @ref, or put the command in backticks if it is only text"],
      ["unknown-command", "varde does not support \\weakgroup", "Write @addtogroup, or put the command in backticks if it is only text"],
      ["unknown-command", "varde does not support @fn", "Say it in another way, or put the command in backticks if it is only text"],
    ]);
  });

  // Doxygen: the same.
  it("reads \\n as a line break, also after a word", () => {
    expect(text("One.\\n Two\\n", "C:\\n \\n")).toEqual([[t("One."), { type: "break" }, t(" Two"), { type: "break" }, t(" C:\\n "), { type: "break" }], []]);
  });

  it.each([
    ["@parm", "Write @param"], ["@paramm", "Write @param"], ["@pbram", "Write @param"], ["@raram", "Write @param"], ["@barm", PLAIN],
    ["@bireft", PLAIN], ["@breif", "Write @brief"], ["@tpram", "Write @tparam"], ["@d", PLAIN], ["@Note", "Write @note"],
    ["@constructor", PLAIN],
  ])("suggests a command for %s", (command, suggestion) => {
    expect(parse(lines(command)).problems).toMatchObject([{ rule: "unknown-command", suggestion }]);
  });

  it.each([
    ["@param", "@param needs the name of a parameter"],
    ["@param[in]", "@param needs the name of a parameter"],
    ["@param[foo] x", "@param needs [in], [out] or [in,out] as the direction"],
    ["@param[constructor] x", "@param needs [in], [out] or [in,out] as the direction"],
    ["@tparam", "@tparam needs the name of a parameter"],
    ["@retval", "@retval needs a value"],
    ["@throws", "@throws needs the type of an exception"],
    ["@throws A, B when", "@throws needs a single type of exception"],
    ["@defgroup", "@defgroup needs the name of a group"],
    ["@defgroup a.b C", "@defgroup needs the name of a group"],
    ["@ingroup", "@ingroup needs the name of a group"],
    ["@ingroup a, b", "@ingroup needs the name of a group"],
    ["@anchor a/b", "@anchor needs a name"],
    ["@namespace", "@namespace needs the name of a namespace"],
    ["@copydoc", "@copydoc needs the name of a symbol"],
    ["@anchor", "@anchor needs a name"],
    ["@ref", "@ref needs the name of a symbol"],
    ["@c", "@c needs a word"],
    ["@snippet", "@snippet needs the name of a file"],
    ["\\endcode", "\\endcode needs a \\code before it"],
    ["@endverbatim", "@endverbatim needs a @verbatim before it"],
    ["\\f]", "\\f] needs a \\f[ before it"],
    ["@f}", "@f} needs a \\f{ before it"],
    ["\\f$ x", "\\f$ needs another \\f$ in the same paragraph"],
    ["\\f[ x", "\\f[ needs a \\f] at the end of the formula"],
    ["\\f{a} x", "\\f{ needs an environment and an end, as in \\f{align}{ ... \\f}"],
    ["\\f{} x \\f}", "\\f{ needs an environment and an end, as in \\f{align}{ ... \\f}"],
  ])("reports %s", (source, message) => {
    const { entries, problems } = parse(lines(`A ${source}`));
    expect(problems[0]).toMatchObject({ rule: "malformed-command", line: 1, column: 7, message });
    // The command stays in the text, and so does everything after it.
    expect((entries[0] as DocsEntry).docs?.brief[1]).toEqual(unknown((/^\W\w*(?<=f)[$[\]{}]|^\W\w+/.exec(source) as RegExpExecArray)[0]));
  });

  it("does not let a formula without an end reach into the next paragraph", () => {
    expect(complaints("a \\f$ x", "", "b \\f$y\\f$ c")).toEqual([
      "1:7 malformed-command: \\f$ needs another \\f$ in the same paragraph",
    ]);
  });

  it("does not take the command in the next line for a word", () => {
    const { entries, problems } = parse(lines("Uses @ref", "@param x a"));
    expect(entries).toMatchObject([{ docs: { brief: [t("Uses "), unknown("@ref")], params: [{ names: ["x"] }] } }]);
    expect(problems).toMatchObject([{ rule: "malformed-command", line: 1, column: 10 }]);
  });

  it("does not let @code in indented code hide what follows", () => {
    for (const rest of [[], ["", "@code", "c", "@endcode"]]) {
      expect(read(lines("A.", "", "    @code", "", "B.", "", "@param x b", ...rest)).docs).toMatchObject({
        body: [code("@code", ""), p("B."), ...(rest.length > 0 ? [code("c")] : [])], params: [{ names: ["x"] }],
      });
    }
  });

  it("does not let a formula without an end hide a command", () => {
    const { entries, problems } = parse(lines("A \\f[ x", "@param y b", "\\f[ z \\f] \\f{a}{", "\\note c", "\\f{a}{ d \\f}"));
    expect(entries).toMatchObject([
      { docs: { params: [{ names: ["y"], description: [p("b"), { type: "math", tex: "z" }, p(unknown("\\f{"), "a}{")] }], body: [{ kind: "note" }] } },
    ]);
    expect(problems.map(({ rule, line, column }) => [rule, line, column])).toEqual([["malformed-command", 1, 7], ["malformed-command", 3, 15]]);
  });

  it("reports a fence without an end", () => {
    const { entries, problems } = parse(lines("```", "@note"));
    expect(entries).toMatchObject([{ docs: { body: [code("@note", "")] } }]);
    expect(problems).toMatchObject([{ rule: "malformed-command", line: 1, column: 5, message: "``` needs a ``` at its end" }]);
    // In a list, the fence ends with the list.
    const inList = parse(lines("- ~~~", "  @c a", "", "b", "@param x c"));
    expect(inList.entries).toMatchObject([{ docs: { body: [list([code("@c a", "")]), p("b")], params: [{ names: ["x"] }] } }]);
    expect(inList.problems).toMatchObject([{ line: 1, column: 7, message: "~~~ needs a ~~~ at its end" }]);
    expect(complaints("<div>", "```", "@c a")).toEqual(["2:5 malformed-command: ``` needs a ``` at its end", "1:5 malformed-command: <div> needs a </div>"]);
  });

  it("reports an end that probably belongs to another command", () => {
    const { entries, problems } = parse(lines("@code", "a", "@code", "b", "@endcode"));
    expect(entries).toMatchObject([{ docs: { body: [code("a\n@code\nb")] } }]);
    expect(problems).toMatchObject([{ rule: "malformed-command", line: 1, column: 5, message: "@code needs an @endcode" }]);
  });

  // Doxygen: the same.
  it("reads code without an end up to the end of the comment", () => {
    const { entries, problems } = parse(lines("A.", "", "@code", "a", "@note b"));
    expect(entries).toMatchObject([{ docs: { body: [code("a\n@note b")] } }]);
    expect(problems).toMatchObject([{ rule: "malformed-command", line: 3, column: 5, message: "@code needs an @endcode" }]);
    expect(complaints("@verbatim a")).toEqual(["1:5 malformed-command: @verbatim needs an @endverbatim"]);
  });

  it("keeps an unfinished HTML comment", () => {
    expect(text("a <!-- @c b")).toEqual([[t("a <!-- "), c("b", "b")], []]);
  });
});

describe("units", () => {
  const unit = (source: string, options = OPTIONS) => {
    const param = read(`/// @param x ${source}`, options).docs?.params[0];
    return [param?.description, param?.unit?.source ?? null];
  };

  it.each<[string, Block[], string | null]>([
    ["Temperature [K].", [p("Temperature.")], "K"],
    ["Temperature [K]", [p("Temperature")], "K"],
    ["Mole fraction [-].", [p("Mole fraction.")], "-"],
    ["\\f$T_c\\f$ [K].", [p(m("T_c"), ".")], "K"],
    ["\\f$T_c\\f$[K]", [p(m("T_c"))], "K"],
    ["[K].", [], "K"],
    ["Energy [J/(mol\n///   K)].", [p("Energy.")], "J/(mol K)"],
    // Markdown would see emphasis here.
    ["Mass [kg*m*s].", [p("Mass.")], "kg*m*s"],
    // Not a unit, or not at the end.
    ["Number in [0, 1].", [p("Number in [0, 1].")], null],
    ["Fraction [-]. Constant.", [p("Fraction [-]. Constant.")], null],
    ["In kelvin, `[K]`", [p("In kelvin, ", c("[K]"))], null],
    ["Element coeffs[K]", [p("Element coeffs[K]")], null],
    ["See [K](u)", [p("See ", { type: "link", url: "u", title: null, children: [t("K")] })], null],
    ["Items\n/// - a [K]", [p("Items"), list([p("a [K]")])], null],
  ])("%s", (source, description, expected) => {
    expect(unit(source)).toEqual([description, expected]);
  });

  it("follows the options", () => {
    expect(unit("Price [USD/kg].", { units: { enabled: true, extraSymbols: ["USD"] } })).toEqual([[p("Price.")], "USD/kg"]);
    expect(unit("Temperature [K].", { units: { enabled: false, extraSymbols: [] } })).toEqual([[p("Temperature [K].")], null]);
  });

  it("reports what was probably meant to be a unit", () => {
    const { entries, problems } = parse("/// A.\n/// @param s Entropy\n///   [J/molK].");
    expect(entries).toMatchObject([{ docs: { params: [{ description: [p("Entropy [J/molK].")], unit: null }] } }]);
    expect(problems).toEqual([
      {
        rule: "unit-suspect", severity: "warning", file: "a.hpp", line: 3, column: 7, message: "[J/molK] looks like a unit, but is not one",
        suggestion: "Write units as in [J/(mol K)], or put the text in backticks if it is not a unit",
      },
    ]);
  });

  it("leaves the unit of a brief to who knows what the comment documents", () => {
    expect(read("int a; ///< Critical temperature [K].")).toMatchObject({
      docs: { brief: [t("Critical temperature [K].")], unit: null },
      measured: { brief: [t("Critical temperature.")], unit: { source: "K" } },
    });
    const { entries, problems } = parse("/// Entropy [J/molK].\n///\n/// See [K].");
    expect(problems).toEqual([]);
    expect(entries).toMatchObject([{ measured: null, unitProblem: { rule: "unit-suspect", line: 1, column: 13 } }]);
    expect(parse("/// @brief Entropy [J/molK].\n/// @note [K").entries).toMatchObject([{ unitProblem: { line: 1, column: 20 } }]);
  });

  it.each<[string, string[], [number, number]]>([
    ["after an anchor", ["@anchor a", "", "Entropy [J/molK]."], [3, 13]],
    ["before a list", ["Entropy [J/molK]", "- [a]"], [1, 13]],
    ["before a formula", ["Entropy [J/molK] \\f[ x[1] \\f]"], [1, 13]],
    ["written as an entity", ["Entropy &#91;J/molK]"], [1, 5]],
    ["the second one", ["[J/molK] is", "[J/molK]", "- [J/molK]"], [2, 5]],
    ["over two lines", ["Entropy [J/(mol", "  K^)]"], [1, 13]],
  ])("finds the place of a wrong unit: %s", (_, source, [line, column]) => {
    expect(parse(lines(...source)).entries).toMatchObject([{ unitProblem: { line, column } }]);
  });
});
