import { describe, expect, it } from "vitest";
import type { Block, Model } from "../../src/core/model.ts";
import {
  CODE_MARK, FORMULA_MARK, identity, normaliseCode, normaliseCpp, normaliseFormula, normaliseLanguage, normaliseTitle, normaliseType,
  normaliseUnit, qualifiersOf, splitArgs, toComparable,
  type ComparableDocs, type ComparableSymbol,
} from "./comparable.ts";
import { at, code, docs, group, kelvin, model, paragraph, param, section, symbol, text } from "./hand-written.ts";

describe("normalisation", () => {
  it("ignores white space in C++, unless it separates words", () => {
    expect(normaliseCpp(" const  std::array< T, N *N > & ")).toBe("const std::array<T,N*N>&");
    expect(normaliseCpp("unsigned int")).not.toBe(normaliseCpp("unsignedint"));
    expect(normaliseType("[[maybe_unused]] const int")).toBe("const int");
  });

  it("writes units in one way", () => {
    for (const written of ["Temperature [K]", "Temperature [K].", "Temperature. [K]", "Temperature [ K ]"]) {
      expect(normaliseUnit(written)).toBe("Temperature [K]");
    }
    expect(normaliseUnit("Fractions [-], normalised.")).toBe("Fractions [-], normalised.");
    expect(normaliseUnit("[K].")).toBe("[K]");
    // An index: if our parser takes it for a unit, that must stay visible.
    expect(normaliseUnit("The value of x[i].")).toBe("The value of x[i].");
  });

  it("keeps the shape of code", () => {
    expect(normaliseCode("\n  if (a)  \n\n    b;\n\n")).toBe("if (a)\n\n  b;");
    expect(normaliseCode("")).toBe("");
    expect(normaliseCode("\tif (a)\n\t\tb;\tc;")).toBe("if (a)\n    b;  c;");
    expect([".cpp", "example.hpp", "C++", ""].map(normaliseLanguage)).toEqual(["cpp", "cpp", "cpp", "cpp"]);
    expect(normaliseLanguage(".py")).toBe("py");
  });

  it("keeps inline and display formulas apart", () => {
    expect(normaliseFormula(" a\n b ", false)).toBe("$a b$");
    expect(normaliseFormula("a b", true)).toBe("\\[a b\\]");
    expect(normaliseFormula("\\begin{align} a \\end{align}", true)).toBe("\\begin{align} a \\end{align}");
    expect(normaliseFormula("\\begin{pmatrix} a \\end{pmatrix}", false)).toBe("$\\begin{pmatrix} a \\end{pmatrix}$");
  });

  it("splits only the last template arguments from a name", () => {
    expect(["A<int>::B<C<T>,2>", "A<int>::B", "A", "operator>"].map(splitArgs))
      .toEqual([["A<int>::B", "<C<T>,2>"], ["A<int>::B", ""], ["A", ""], ["operator>", ""]]);
  });

  it("ignores only pairs of marks in titles", () => {
    expect(normaliseTitle("**Core** `API` of *mine*")).toBe("Core API of mine");
    expect(normaliseTitle("a*b and T* or `")).toBe("a*b and T* or `");
  });

  it.each([
    ["T & at ( int i ) &", "at", "&"],
    ["const T& at(int i) const && noexcept(noexcept(f() const))", "at", "const &&"],
    ["template<class T = decltype(get(1))> requires (get(2) < 3) auto get(T) const -> int", "get", "const"],
    ["void operator()(int) volatile", "operator()", "volatile"],
    ["bool operator<(const A& b) const", "operator<", "const"],
    ["explicit operator const char*() const", "operator const char*", "const"],
    ["virtual ~A() = 0", "~A", ""],
    ["auto f() -> const int&", "f", ""],
    ["template<> void f<A<(1 > 0)>>(int) const", "f", "const"],
    ["int constant()", "constant", ""],
    ["int value", "value", ""],
    ["int get() volatile const &&", "get", "const volatile &&"],
    ["const int (&data(int) const)[3]", "data", "const"],
    ["void f(int (*g)(int) const)", "f", ""],
  ])("finds the qualifiers of %s", (signature, name, expected) => {
    expect(qualifiersOf(signature, name)).toBe(expected);
  });
});

describe("toComparable", () => {
  const only = (symbols: Parameters<typeof model>[0], id: string): ComparableSymbol => {
    const index = symbols.findIndex((candidate) => candidate.id === id);
    const found = toComparable(model(symbols)).symbols[index];
    if (!found) throw new Error(`No symbol ${id}`);
    return found;
  };
  const convertDocs = (parts: Parameters<typeof docs>[0]): ComparableDocs | null =>
    only([symbol({ kind: "function", name: "f", docs: docs(parts) })], "f").docs;

  it("builds names from the parents, with the arguments of specialisations", () => {
    const symbols = [
      symbol({ id: "ns", kind: "namespace", name: "n" }),
      symbol({ id: "A", kind: "class", name: "A", qualifiedName: "n::A", parent: "ns", specializationArgs: "< int, 2 >" }),
      symbol({ id: "f", kind: "method", name: "f", qualifiedName: "n::A::f", parent: "A" }),
      symbol({ id: "e", kind: "enum", name: "", qualifiedName: "n::A", parent: "A" }),
      symbol({ id: "red", kind: "enumerator", name: "red", qualifiedName: "n::A::red", parent: "e" }),
    ];
    expect(toComparable(model(symbols)).symbols.map(({ name }) => name))
      .toEqual(["n", "n::A<int,2>", "n::A<int,2>::f", "n::A<int,2>::(anonymous)", "n::A<int,2>::(anonymous)::red"]);
  });

  it("lets enumerators go through their enum, and leaves out anonymous scopes", () => {
    const named = (qualifiedName: string): string => only([
      symbol({ id: "ns", kind: "namespace", name: "n" }),
      symbol({ id: "hidden", kind: "namespace", name: "", qualifiedName: "n", parent: "ns" }),
      symbol({ id: "E", kind: "enum", name: "E", qualifiedName: "n::E", parent: "hidden" }),
      symbol({ id: "red", kind: "enumerator", name: "red", qualifiedName, parent: "E" }),
    ], "red").name;
    expect(named("n::E::red")).toBe("n::(anonymous)::E::red");
    for (const wrong of ["n::red", "n::(anonymous)::E::red"]) {
      expect(named(wrong)).toBe(`${wrong} (but inside its parents n::(anonymous)::E::red)`);
    }
  });

  // Whichever of the two is right, the other is a fault, so the result must not equal Doxygen's name.
  it("does not hide a qualified name that contradicts the parents", () => {
    const ns = symbol({ id: "ns", kind: "namespace", name: "n" });
    expect(only([ns, symbol({ id: "f", kind: "function", name: "f", qualifiedName: "other::f", parent: "ns" })], "f").name)
      .toBe("other::f (but inside its parents n::f)");
    expect(only([symbol({ id: "f", kind: "function", name: "f", qualifiedName: "n::f", parent: "gone" })], "f").name)
      .toBe("n::f (a parent is missing)");
  });

  it("rejects a symbol that is suppressed and still there", () => {
    const f = symbol({ id: "f", kind: "function", name: "f" });
    const suppressed = (id: string): Model["suppressed"] => [{ id, qualifiedName: id, kind: "function", rule: "private" }];
    expect(() => toComparable({ ...model([f]), suppressed: suppressed("f") })).toThrow("f is suppressed, but also");
    expect(toComparable({ ...model([f]), suppressed: suppressed("g") }).symbols).toHaveLength(1);
  });

  it("identifies overloads by parameter types and qualifiers", () => {
    const parent = symbol({ id: "A", kind: "struct", name: "A" });
    const method = symbol({
      id: "at", kind: "method", name: "at", qualifiedName: "A::at", parent: "A",
      signature: code("T & at ( int i ) const &"), params: [param("i", "std::array< int , 3 >")],
    });
    expect(identity(only([parent, method], "at"))).toBe("A::at(std::array<int,3>) const &");
    expect(identity(only([symbol({ kind: "function", name: "f", params: [param(null, "void")] })], "f"))).toBe("f()");
    expect(identity(only([symbol({ kind: "macro", name: "M", params: [param("x", "")] })], "M"))).toBe("M");
  });

  it("does not hide a static data member that the model calls a variable", () => {
    const kindOf = (kind: "variable" | "field"): string =>
      only([symbol({ id: "A", kind: "struct", name: "A" }), symbol({ id: "x", kind, name: "x", qualifiedName: "A::x", parent: "A" })], "x").kind;
    expect([kindOf("variable"), kindOf("field")]).toEqual(["variable", "field"]);
  });

  it("reads template parameters, constraints, bases, groups and sections", () => {
    const concept = symbol({ id: "c", kind: "concept", name: "C" });
    const base = symbol({ id: "b", kind: "class", name: "B" });
    const link = { kind: "symbol", text: "C", target: "c" } as const;
    const derived = symbol({
      id: "d", kind: "class", name: "D", groups: ["g2", "g1"], section: "s",
      templateParams: [
        { kind: "type", name: "T", introducer: [link], isPack: false, default: code("n :: X"), range: at(1) },
        { kind: "type", name: "Ts", introducer: code("typename ..."), isPack: true, default: null, range: at(1) },
        { kind: "value", name: null, introducer: code("int"), isPack: false, default: null, range: at(1) },
      ],
      constraints: [code("sizeof ( T ) > 1")],
      bases: [
        { access: "public", isVirtual: true, type: code("B < T , N >"), target: "b" },
        { access: "private", isVirtual: false, type: code("std::vector < T >"), target: "outside" },
        { access: "public", isVirtual: false, type: code("T"), target: null },
      ],
      requirements: [{ tokens: code("a"), docs: null }, { tokens: code("typename T::type"), docs: docs({ brief: [text("Needed.")] }) }],
    });
    const result = toComparable(model(
      [concept, base, derived],
      [group({ id: "g1", title: "One *title*" }), group({ id: "g2", title: "Two", parents: ["g1"] })],
      [section({ id: "s", title: "Section", parent: "b" }), section({ id: "t", title: "Outside" })],
    ));
    expect(result.symbols[2]).toMatchObject({
      groups: ["g1", "g2"],
      section: "Section",
      templateParams: [
        { name: "T", introducer: "C", concept: "C", default: "n::X" },
        { name: "Ts", introducer: "typename...", concept: null, default: null },
        { name: "", introducer: "int", concept: null, default: null },
      ],
      constraints: ["sizeof(T)>1"],
      bases: [
        { access: "public", isVirtual: true, name: "B", args: "<T,N>" },
        { access: "private", isVirtual: false, name: "std::vector", args: "<T>" },
        { access: "public", isVirtual: false, name: "T", args: "" },
      ],
      requirements: [{ code: "typename T::type", docs: { brief: { text: "Needed." } } }],
    });
    expect(result.groups).toEqual([
      { id: "g1", title: "One title", parents: [], docs: null },
      { id: "g2", title: "Two", parents: ["g1"], docs: null },
    ]);
    expect(result.sections).toEqual([
      { title: "Section", scope: "B", docs: null },
      { title: "Outside", scope: null, docs: null },
    ]);
  });

  it("flattens every inline node", () => {
    const ref = { query: "x", target: null, status: "unresolved" } as const;
    expect(convertDocs({
      brief: [
        text("a "), { type: "emphasis", children: [text("b")] }, { type: "strong", children: [text("c")] },
        { type: "strikethrough", children: [text("d")] }, { type: "code", text: "e", ref: null },
        { type: "link", url: "u", title: null, children: [text("f")] }, { type: "symbol", ref, children: [text("g")] },
        { type: "image", url: "u", alt: "h", title: null }, { type: "anchor", id: "nothing" }, { type: "break" },
        { type: "html", html: "<b>" }, text("i"), { type: "html", html: "</b>" }, { type: "html", html: "<br/>" },
        { type: "html", html: "<script>" }, { type: "unknown-command", text: "@what" }, { type: "math", tex: "x" },
      ],
    })?.brief).toEqual({ text: `a bcdefgh i <script>@what${FORMULA_MARK}`, formulas: ["$x$"], code: [] });
  });

  it("flattens every block, and separates notes wherever they are", () => {
    const note: Block = {
      type: "note", kind: "par", title: [text("Title")],
      children: [paragraph("outer"), { type: "note", kind: "pre", title: null, children: [paragraph("inner")] }],
    };
    const result = convertDocs({
      body: [
        paragraph("p"), { type: "heading", level: 2, children: [text("h")] },
        { type: "list", ordered: false, start: 1, items: [[paragraph("l1"), note], [paragraph("l2")]] },
        { type: "table", align: [null], header: [[text("th")]], rows: [[[text("td")]]] },
        { type: "math", tex: "y" }, { type: "rule" }, { type: "quote", children: [paragraph("q")] },
        { type: "html", html: "<div>" }, { type: "verbatim", text: "v" }, { type: "code", lang: "py", text: "c" },
        { type: "snippet", file: "a.cpp", tag: null, lang: "cpp", text: "s" },
        { type: "snippet", file: "b.cpp", tag: null, lang: "cpp", text: null },
      ],
    });
    expect(result?.body).toEqual({
      text: `p h l1 l2 th td ${FORMULA_MARK} q <div> ${Array(4).fill(CODE_MARK).join(" ")}`,
      formulas: ["\\[y\\]"],
      code: [
        { lang: "verbatim", text: "v" }, { lang: "py", text: "c" }, { lang: "cpp", text: "s" },
        { lang: "cpp", text: "(not loaded: b.cpp)" },
      ],
    });
    expect(result?.notes).toEqual([
      { kind: "par", title: "Title", description: { text: "outer", formulas: [], code: [] } },
      { kind: "pre", title: "", description: { text: "inner", formulas: [], code: [] } },
    ]);
  });

  it("puts units back into the text", () => {
    const description = [paragraph("Temperature")];
    expect(convertDocs({
      brief: [text("Brief.")], unit: kelvin,
      params: [{ names: ["T"], direction: "in", description, unit: kelvin, line: 1 }],
      returns: { description: [], unit: kelvin },
      retvals: [{ value: "0", description }],
    })).toMatchObject({
      brief: { text: "Brief [K]" },
      params: [{ name: "T", direction: "in", description: { text: "Temperature [K]" } }],
      returns: { text: "[K]" },
      retvals: [{ name: "0", description: { text: "Temperature" } }],
    });
  });

  it("treats an empty comment as none", () => {
    expect(convertDocs({})).toBeNull();
  });
});
