/** Expectations are written by reading the headers in `fixtures`, not copied from the output. */
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import {
  CODE_MARK, FORMULA_MARK, identity,
  type Comparable, type ComparableSymbol, type ComparableText,
} from "./comparable.ts";
import { convert } from "./convert.ts";
import { runDoxygen } from "./run.ts";

const root = fileURLToPath(new URL("fixtures", import.meta.url));
const read = (header: string): Comparable => convert(runDoxygen({ root, headers: [header] }).xml);

function find(result: Comparable, subject: string): ComparableSymbol {
  const found = result.symbols.filter((symbol) => identity(symbol) === subject);
  if (found.length !== 1 || !found[0]) throw new Error(`${found.length} symbols are called ${subject}`);
  return found[0];
}

const plain = (text: string): ComparableText => ({ text, formulas: [], code: [] });

describe("symbols", () => {
  let result: Comparable;
  beforeAll(() => {
    result = read("symbols.hpp");
  });

  it("finds each symbol once, with its kind and access", () => {
    const listed = result.symbols.map((symbol) => `${symbol.access} ${symbol.kind} ${identity(symbol)}`);
    expect(listed.sort()).toEqual([
      "public macro PLAIN",
      "public macro CALL",
      "public function global_function()",
      "public namespace lib",
      // Not in the header: Doxygen makes it up because the header mentions `std`.
      "public namespace std",
      "public concept lib::Sized",
      "public struct lib::Empty",
      "public class lib::Widget",
      "public constructor lib::Widget::Widget()",
      "public constructor lib::Widget::Widget(int)",
      "public destructor lib::Widget::~Widget()",
      "public conversion lib::Widget::operator bool() const",
      "public method lib::Widget::operator==(const Widget&) const",
      "public method lib::Widget::at(int) &",
      "public method lib::Widget::at(int) const &",
      "public field lib::Widget::limit",
      "public method lib::Widget::call(As&&...)",
      "public function lib::swap(Widget&, Widget&)",
      // Declared as a friend as well.
      "public function lib::helper(Widget&)",
      "public enum lib::Widget::Mode",
      "public enumerator lib::Widget::Mode::on",
      "public enumerator lib::Widget::Mode::off",
      "protected type-alias lib::Widget::value_type",
      "private struct lib::Widget::Node",
      "public union lib::Widget::Node::(anonymous)",
      "public field lib::Widget::Node::(anonymous)::a",
      "public field lib::Widget::Node::(anonymous)::b",
      "private field lib::Widget::count_",
      "public deduction-guide lib::Widget(int)",
      "public function lib::use(T)",
      "public function lib::use(T)",
      "public function lib::use(double(&)[3], void(*)(int,double), int[], const int, int)",
      "public function lib::use<int>(int)",
      "public variable lib::pi",
      "public enum lib::Colour",
      "public enumerator lib::Colour::red",
      "public enumerator lib::Colour::green",
      "public namespace lib::(anonymous)",
      "public variable lib::(anonymous)::hidden",
    ].sort());
  });

  it("reads template parameters, constraints and bases", () => {
    const widget = find(result, "lib::Widget");
    expect(widget.templateParams).toEqual([
      { name: "T", introducer: "Sized", concept: null, default: null },
      { name: "N", introducer: "int", concept: null, default: "3" },
      { name: "Box", introducer: "template<class>class", concept: null, default: "Vec" },
      { name: "Rest", introducer: "typename...", concept: null, default: null },
    ]);
    expect(widget.bases).toEqual([
      { access: "public", isVirtual: false, name: "lib::Empty", args: "" },
      { access: "protected", isVirtual: true, name: "std::vector", args: "<T>" },
    ]);
    expect(find(result, "lib::Widget::call(As&&...)")).toMatchObject({
      templateParams: [{ name: "As", introducer: "class...", concept: null, default: null }],
      constraints: ["(N>1)"],
    });
    expect(result.symbols.filter(({ name }) => name === "lib::use").map((symbol) => [
      symbol.templateParams.map(({ introducer, name }) => `${introducer} ${name}`), symbol.constraints,
    ])).toEqual([[["Sized T"], []], [["class T"], ["(sizeof(T)>1)"]], [[], []]]);
  });

  it("reads parameter names, also of macros and unnamed parameters", () => {
    const names = (subject: string): string[] | undefined => find(result, subject).params?.map(({ name }) => name);
    expect(names("CALL")).toEqual(["x", "..."]);
    expect(names("PLAIN")).toEqual([]);
    expect(names("lib::use(double(&)[3], void(*)(int,double), int[], const int, int)"))
      .toEqual(["array", "callback", "raw", "last", ""]);
  });

  it("reads comments inside a requires expression", () => {
    expect(find(result, "lib::Sized").requirements.map(({ code, docs }) => [code, docs.brief.text]))
      .toEqual([["{t.size()}->std::same_as<int>", "Must know its size."]]);
  });
});

describe("documentation", () => {
  let result: Comparable;
  beforeAll(() => {
    result = read("docs.hpp");
  });

  it("separates all roles", () => {
    const item = (name: string, text: string, direction: string | null = null): object =>
      ({ name, direction, description: plain(text) });
    const note = (kind: string, text: string): object => ({ kind, title: "", description: plain(text) });
    expect(find(result, "lib::everything(T, T*, T*, T&)").docs).toEqual({
      brief: plain("The brief description is a paragraph. With two sentences."),
      body: {
        text: `The body has code, bold text -- and a formula ${FORMULA_MARK}. ${FORMULA_MARK} After the formula. ` +
          `one two a b 1 2 ${FORMULA_MARK}`,
        formulas: ["$a + b$", "\\[E = mc^2\\]", "\\begin{align*} a &= b \\end{align*}"],
        code: [],
      },
      tparams: [item("T", "Number type.")],
      params: [
        item("c", "Concentration [mol/m^3]", "in"),
        item("x,y", "Fractions [-]", "out"),
        item("state", "Interval [0, 1] of values.", "in,out"),
      ],
      returns: plain("Pressure [Pa]"),
      retvals: [item("0", "Nothing.")],
      throws: [item("std::logic_error", "If it is bad.")],
      notes: [
        note("pre", "First."),
        note("pre", "Second."),
        note("post", "Post."),
        note("invariant", "Invariant."),
        note("note", "Note."),
        note("warning", "Warning."),
        note("attention", "Attention."),
        note("remark", "Remark."),
        note("deprecated", "Old."),
        note("since", "1.0"),
        note("todo", "Later."),
        note("see", "other"),
        {
          kind: "par",
          title: "Title",
          description: {
            text: `Titled. ${CODE_MARK}`,
            formulas: [],
            code: [{ lang: "cpp", text: "if (a < b) {\n\n  run();   // now\n}" }],
          },
        },
      ],
    });
  });

  it("finds the brief description of every kind of comment", () => {
    const text = (subject: string): (string | undefined)[] => {
      const { docs } = find(result, subject);
      return [docs?.brief.text, docs?.body.text];
    };
    expect(text("lib::explicit_brief()")).toEqual(["Explicit brief.", "Explicit details."]);
    expect(text("lib::one_line")).toEqual(["One line [K]", ""]);
    expect(text("lib::trailing")).toEqual([`Trailing ${FORMULA_MARK} [K]`, ""]);
    expect(text("lib::Mode::on")).toEqual(["Is on.", ""]);
    expect(find(result, "lib::Mode::off").docs).toBeNull();
    expect(find(result, "lib::nothing()").docs).toBeNull();
  });

  it("keeps verbatim text", () => {
    expect(find(result, "lib::raw()").docs?.body.code).toEqual([{ lang: "verbatim", text: "raw *x*\n  indented" }]);
  });
});

describe("groups and @name blocks", () => {
  let result: Comparable;
  beforeAll(() => {
    result = read("groups.hpp");
  });

  it("reads groups, their titles, nesting and members", () => {
    expect(result.groups.map(({ id, title, parents, docs }) => [id, title, parents, docs?.brief.text, docs?.body.text]).sort())
      .toEqual([
        ["inner", "Inner group", ["outer"], undefined, undefined],
        ["outer", "Outer group", [], "About the outer group.", "More about it."],
      ]);
    const members = result.symbols.filter(({ groups }) => groups.length > 0);
    expect(members.map((symbol) => [identity(symbol), symbol.groups]).sort()).toEqual([
      ["lib::Any", ["outer"]],
      ["lib::Tag", ["inner"]],
      // Only the other overload has `@ingroup`: Doxygen puts a whole `@name` block into the group of its member.
      ["lib::pressure(const double*)", ["inner"]],
      ["lib::pressure(double)", ["inner"]],
    ]);
  });

  it("reads blocks, also when a member is in a group", () => {
    expect(result.sections.map(({ title, scope, docs }) => [title, scope, docs?.brief.text]).sort()).toEqual([
      ["Access", "lib::Holder", undefined],
      ["Pressure", null, "Pressure and its derivatives."],
    ]);
    const members = result.symbols.filter(({ section }) => section !== null);
    expect(members.map((symbol) => [identity(symbol), symbol.section]).sort()).toEqual([
      ["lib::Holder::get() const", "Access"],
      ["lib::Holder::value", "Access"],
      ["lib::pressure(const double*)", "Pressure"],
      ["lib::pressure(double)", "Pressure"],
    ]);
  });
});

describe("what is easily lost", () => {
  let result: Comparable;
  beforeAll(() => {
    result = read("subtle.hpp");
  });

  it("keeps a comment that is only a character written as an entity", () => {
    expect(find(result, "lib::only_a_character()").docs?.brief).toEqual(plain("α"));
  });

  it("keeps an inline environment apart from a display one", () => {
    expect(find(result, "lib::inline_environment()").docs?.brief.formulas)
      .toEqual(["$\\begin{pmatrix} a \\end{pmatrix}$"]);
  });

  it("keeps the order of parameters and notes, and default values", () => {
    const { params, docs } = find(result, "lib::order(int, int)");
    expect(params?.map((param) => param.default)).toEqual([null, "1+2"]);
    expect(docs?.params.map(({ name }) => name)).toEqual(["y", "x"]);
    expect(docs?.notes.map(({ kind }) => kind)).toEqual(["pre", "note"]);
  });

  it("finds comments inside the parentheses", () => {
    expect(find(result, "lib::inside(int, int)").docs?.params)
      .toEqual([{ name: "x", direction: null, description: plain("Inside the parentheses.") }]);
  });

  it("knows which requirement a comment is about", () => {
    expect(find(result, "lib::Two").requirements.map(({ code, docs }) => [code, docs.brief.text])).toEqual([
      ["{t.size()}->std::same_as<int>", "Has a size."],
      ["typename T::type", "Has a type."],
    ]);
  });

  it("keeps a friend whose template header differs from the function outside", () => {
    const overloads = result.symbols.filter(({ name }) => name === "lib::overloaded");
    expect(overloads.map(({ templateParams }) => templateParams[0]?.introducer).sort()).toEqual(["Two", "class"]);
  });

  it("keeps blocks with the same title in different namespaces, and the scope of one with only friends", () => {
    expect(result.sections.map(({ title, scope }) => [title, scope]).sort())
      .toEqual([["Friends", "lib::Holder"], ["Utility", null], ["Utility", null]]);
  });

  it("keeps template arguments in the title of a group", () => {
    expect(result.groups.map(({ title }) => title)).toEqual(["Vector<T> of x"]);
  });
});

describe("unusual spelling in the XML", () => {
  let result: Comparable;
  beforeAll(() => {
    result = read("spelling.hpp");
  });

  it("finds the kind of constexpr conversions, and qualifiers in any order", () => {
    expect(find(result, "lib::Spelled::operator bool() const").kind).toBe("conversion");
    expect(find(result, "lib::Spelled::operator int() const").kind).toBe("conversion");
    expect(find(result, "lib::Spelled::both() const volatile").kind).toBe("method");
  });

  it("does not take a using declaration for another function", () => {
    expect(result.symbols.map(({ name }) => name).filter((name) => name.endsWith("shared"))).toEqual(["lib::shared"]);
  });

  it("finds the class of a block of operators once, also when it is in a group", () => {
    expect(result.sections.map(({ title, scope }) => [title, scope])).toEqual([["Streams -- of x", "lib::Spelled"]]);
  });

  it("reads titles as written", () => {
    expect(result.groups.map(({ title }) => title)).toEqual(["Box<T> and a -- b, c --- d"]);
  });

  it("keeps comments in examples, and special characters in <pre>", () => {
    expect(find(result, "lib::example()").docs?.body.code).toEqual([
      { lang: "cpp", text: "int a; /// doc\n/** block */" },
      { lang: "verbatim", text: "c © x" },
    ]);
  });
});

// If one of these fails after a change of Doxygen's version, the fault is gone and so must be the accepted differences.
describe("known faults of Doxygen, which stay visible", () => {
  let result: Comparable;
  beforeAll(() => {
    result = read("faults.hpp");
  });

  it("does not link concepts", () => {
    expect(find(result, "lib::constrained(T)").templateParams)
      .toEqual([{ name: "T", introducer: "Number", concept: null, default: null }]);
  });

  it("replaces a template argument by the parameter's default", () => {
    expect(find(result, "lib::Derived").bases).toMatchObject([{ name: "lib::Base", args: "<7>" }]);
  });

  it("copies members of the primary template into a specialisation", () => {
    expect(find(result, "lib::Store<int>::special_only()").kind).toBe("method");
    expect(find(result, "lib::Store<int>::primary_only()").kind).toBe("method");
  });

  it("merges the first comment after @{ into the block", () => {
    expect(result.sections).toMatchObject([
      { title: "Family", docs: { brief: { text: "About the family." }, body: { text: "About the first member." } } },
    ]);
    expect(find(result, "lib::first()").docs).toBeNull();
  });
});
