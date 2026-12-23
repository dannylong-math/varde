/** Small cases that need no fixture of their own. Doxygen is asked about the fixtures only. */
import { describe, expect, it } from "vitest";
import type { Model, Symbol } from "../../src/core/model.ts";
import { lines, modelOf, problems } from "../support/build.ts";

describe("comments", () => {
  it("belong to what is next to them, also in unusual places", () => {
    const model = modelOf(`namespace f {
enum E { one /** One. */, two };
enum F { three /// Three.
  , four };
typedef struct { struct { int x; } inner; ///< Inner.
} T;
int list[] = { 1, ')' ///< In a list.
};
int /** Before the name. */ name;
/// Of the enum.
enum { a };
struct { /** Of x. */ int x; } point, ///< The point.
  other;
struct {
  /// At the end.
} empty;
struct B { union { int y;
  /// At the end.
}; };
}`);
    expect(lines(model, /^(= .*(E|F|T|name|point|enum|inner)\b|:)/)).toEqual([
      "= enum f::E @2", "= enumerator f::E::one @2 #E-one", ": One.", "= enumerator f::E::two @2 #E-two",
      "= enum f::F @3-4", "= enumerator f::F::three @3-4 #F-three", ": Three.", "= enumerator f::F::four @4 #F-four",
      "= type-alias f::T @5-6",
      "= variable f::name @9", ": Before the name.",
      "= enum (anonymous) @11", ": Of the enum.", "= enumerator f::a @11 #enum-a-a",
      "= variable f::point @12", ": The point.",
      ": Of x.",
      "= struct f::T @5-6",
      "= field f::T::inner @5", ": Inner.", "= field f::T::x @5",
    ]);
    expect(problems(model)).toEqual([
      "orphan-comment a.hpp:7 This comment is inside f::list, but not next to a declaration",
      "orphan-comment a.hpp:15 This comment is inside f::empty, but not next to a declaration",
      "orphan-comment a.hpp:18 This comment is inside this union, but not next to a declaration",
    ]);
  });

  it("report `///<` with nothing before it", () => {
    expect(problems(modelOf("///< Nothing.\nnamespace f { int a; }"))).toEqual([
      "orphan-comment a.hpp:1 There is no declaration before this comment that it can document",
    ]);
  });

  it("need the folder in @file when several files have the name", () => {
    const model = modelOf({
      "a.hpp": "/// @file x.hpp\n/// Which?\n\n/// @file two/x.hpp\n/// This.", "one/x.hpp": "/// @file x.hpp\n/// Own.", "two/x.hpp": "",
    });
    expect(lines(model, /^(file|:)/)).toEqual(["file one/x.hpp", ": Own.", "file two/x.hpp", ": This."]);
    expect(problems(model)).toContain("orphan-comment a.hpp:1 Several files are called x.hpp");
  });
});

describe("blocks", () => {
  it("of @name without braces end at the next one, at @} and at the end of the scope", () => {
    const model = modelOf(`namespace f {
/// @{
/// @name One

int a;
/// @name Two

int b;
/// @}
int c;
struct A {
  /// @name In a class
  int x;
};
int d;
/// @name One
/// Again.

int e;
}
/// @name Outside

/// @file`, { namespaces: ["::"] });
    expect(lines(model, /^(= (variable|field)|name)/)).toEqual([
      "= variable f::a @5 (name One)", "= variable f::b @8 (name Two)", "= variable f::c @10", "= variable f::d @15",
      "= variable f::e @19 (name One)", "= field f::A::x @13 (name In a class)",
      "name One", "name Two", "name In a class in f::A", "name One", "name Outside",
    ]);
    expect(Object.keys(model.namedSections)).toEqual(["f@One", "f@Two", "f::A@In a class", "f@One~2", "@Outside"]);
  });

  it("must close in the scope that they open in", () => {
    expect(problems(modelOf("namespace f {\n/// @{\nstruct A {\n  /// @}\n  int x;\n};\n}"))).toEqual([
      "group-unbalanced a.hpp:4 @} closes the @{ of line 2, which is in another scope",
    ]);
  });

  it("of one group can be in several places, but it has one title", () => {
    const model = modelOf(`/// @addtogroup g
/// First.

/// @defgroup g Title
/// Second.

/// @defgroup g Title

/// @addtogroup g Ignored

/// @defgroup g Other
`);
    expect(lines(model, /^(group|:|\|)/)).toEqual(['group g "Title"', ": First.", "| Second."]);
    expect(problems(model)).toEqual([
      "unresolved-link -:0 There is no namespace f in the headers", 'malformed-command a.hpp:11 The group g already has the title "Title"',
    ]);
  });
});

describe("problems", () => {
  it("include Clang's, first those without a place and last those of other files", () => {
    const model = modelOf({
      "a.hpp": '#include "other.h"\n#warning "careful"\nnamespace f { Missing x; }', "other.h": "int y = nothing;",
    }, { namespaces: ["f", "g"] });
    expect(model.problems.map(({ rule, severity, file, line }) => [rule, severity, file?.replace(/^.*\//, "") ?? null, line])).toEqual([
      ["unresolved-link", "error", null, 0],
      ["clang-error", "warning", "a.hpp", 2],
      ["clang-error", "error", "a.hpp", 3],
      ["clang-error", "error", "other.h", 1],
    ]);
  });

  it("count the comments in skipped code", () => {
    expect(problems(modelOf("namespace f {\n#if 0\n/// A.\nint a;\n/// B.\nint b;\n#endif\n#if 0\n// Ordinary.\n#endif\n}\n#if 0\nint c;"))).toContain(
      "skipped-code a.hpp:3 The preprocessor skips lines 3 to 6, which contain 2 documentation comments, because of #if 0",
    );
  });

  it("suggest the only name that is left, and otherwise nothing special", () => {
    const { problems: found } = modelOf("namespace f {\n/// @param one A.\n/// @param c B.\nvoid go(int a, int b, int c);\n/// @param one A.\nvoid to(int a);\n}");
    expect(found.map(({ suggestion }) => suggestion)).toEqual(["Correct the name, or remove the description", "Did you mean a?"]);
  });

  it("don't ask for documentation of what is defaulted or private", () => {
    const model = modelOf("/// F.\nnamespace f {\nstruct A {\n  A() = default;\n  void go();\n private:\n  int x;\n};\n}", { lint: { undocumented: true } });
    expect(problems(model).slice(-2)).toEqual(["undocumented a.hpp:3 f::A has no documentation", "undocumented a.hpp:5 f::A::go has no documentation"]);
  });

  it("find the line of a formula that has only an environment", () => {
    const model = modelOf("namespace f {\n/// A.\n///\n/// \\f[\\begin{nope}\\end{nope}\\f]\nint a;\n}");
    expect(model.problems).toMatchObject([{ rule: "math-invalid", line: 2 }]);
  });
});

it("only using declarations in classes can have comments", () => {
  const model = modelOf(`namespace f {
struct A { void go(); int size; };
struct B : A {
  /// Makes it visible.
  using A::go;
 private:
  /** Hidden. */ using A::size;
  /// Where nothing follows.
};
/// In a namespace.
using ::f::A;
}
/// In none.
using f::B;`);
  expect(problems(model)).toEqual([8, 10, 13].map((line) => expect.stringMatching(`^orphan-comment a.hpp:${line} `) as string));
  expect(lines(model, /^(using|:)/)).toEqual(["using go -> f::A::go", ": Makes it visible.", "using size -> f::A::size (private)", ": Hidden."]);
});

describe("using declarations", () => {
  const HEADER = `namespace f {
/// @anchor a A.
struct A { int x; int y; int z; int nothing; protected: int p; };
/// B.
struct B : A {
  /// Shown. @anchor shown
  using A::x;
  using A::y;
  using A::z;
 protected:
  /// Protected.
  using A::p;
 private:
  /// Private.
  using A::nothing;
};
/// See @ref shown.
void go();
}`;

  it("are hidden as members are", () => {
    const usings = (include: object) => lines(modelOf(HEADER, { include }), /^using/);
    expect(usings({ protected: false, private: false })).toEqual(["using x -> f::A::x", "using y -> f::A::y", "using z -> f::A::z"]);
    // Without the members, only what has a comment is left.
    expect(usings({ undocumented: false, private: false })).toEqual(["using x -> ?", "using p -> ? (protected)"]);
    const model = modelOf(HEADER, { include: { protected: false, private: false } });
    expect(problems(model)).toEqual([]);
    expect(lines(model, /See/)).toEqual([": See {shown -> f/B#shown}."]);
  });

  it("are hidden by @internal, and keep a class that has nothing else with documentation", () => {
    const source = `namespace f {
struct A { int x; int y; };
struct B : A {
  /// @internal
  using A::x;
  /// Shown.
  /// @internal
  /// Not this.
  using A::y;
};
struct C : A { /** @internal Not this. */ using A::x; };
}`;
    expect(lines(modelOf(source), /^(using|:)/)).toEqual(["using y -> f::A::y", ": Shown."]);
    const model = modelOf(source, { include: { undocumented: false } });
    expect(lines(model, /^(page class|using|:)/)).toEqual(['page class f/B "f::B"', "using y -> ?", ": Shown."]);
    expect(problems(model)).toEqual([]);
  });

  it("have no groups", () => {
    const model = modelOf("/// @defgroup g G\nnamespace f {\nstruct A { int x; };\nstruct B : A {\n  /// Shown.\n  /// @ingroup g\n  using A::x;\n};\n}");
    expect(problems(model)).toEqual([expect.stringMatching(/^malformed-command a.hpp:6 @ingroup does nothing for a using declaration/)]);
  });

  it("name no member of a template when its specialisations have others", () => {
    const model = modelOf(`namespace f {
struct Top { void same(); };
template <int n, class T> struct A : Top { A(int); void go(); void only(); };
template <class T> struct A<2, T> : Top { void go(); };
template <class T> struct B : A<2, T> {
  using A<2, T>::go;
  using A<2, T>::same;
  using A<2, T>::only;
  using A<2, T>::A;
};
}`);
    expect(lines(model, /^using/)).toEqual(["using go -> ?", "using same -> f::Top::same", "using only -> f::A::only", "using A (constructors) -> ?"]);
  });

  it("can be of an enum with all its enumerators", () => {
    const model = modelOf(`#include <limits>
#define F_ALL(name) using enum name;
namespace f {
/// Kinds.
enum class Kind { one };
struct Box {
  enum class In { two };
  /// All kinds.
  using enum Kind;
  using enum ::f::Box::In;
};
struct Other { F_ALL(Kind) using enum std::float_round_style; };
namespace g { using namespace f; struct Last { using enum Kind; }; }
using enum Kind;
}`);
    expect(lines(model, /^(using|: All)/)).toEqual(["using Kind -> f::Kind", ": All kinds.", "using In -> f::Box::In", "using Kind -> ?", "using float_round_style -> ?", "using Kind -> f::Kind"]);
    expect(model.symbols["c:@N@f@S@Box"]?.usings?.map(({ signature }) => signature.map(({ text }) => text).join(""))).toEqual(["using enum Kind", "using enum ::f::Box::In"]);
  });

  it("can name a pack, or the constructors of a template in another", () => {
    const model = modelOf(`namespace f {
template <class T> struct Out { template <class U> struct In { In(int); }; };
template <class... T> struct A : T... {
  /// All.
  using T::operator()...;
  using T::x..., T::y ...;
};
template <class T> struct B : Out<T>::template In<Out<T>> { using Out<T>::template In<Out<T>>::In; };
}`);
    const usings = Object.values(model.symbols).flatMap((symbol) => symbol.usings ?? []);
    expect(usings.map(({ name, isConstructor, signature }) => [name, isConstructor, signature.map(({ text }) => text).join("")])).toEqual([
      ["operator()", false, "using T::operator()..."], ["x", false, "using T::x..."], ["y", false, "using T::y ..."],
      ["In", true, "using Out<T>::template In<Out<T>>::In"],
    ]);
    expect(lines(model, /^: /)).toEqual([": All."]);
    expect(problems(model)).toEqual([]);
  });

  it("find the member through aliases, but not in a parameter or in a circle", () => {
    const model = modelOf(`namespace f {
template <class T> struct A { int x; int y; void operator()(); struct In { int y; }; };
template <class T> using Other = A<T>;
template <class T> struct B : Other<T>, A<T>::In, T::Out {
  using Other<T>::x;
  using Other<T>::operator();
  using Other<T>::nothing;
  using A<T>::In::y;
  using T::Out::y;
  using Mine = typename T::Mine;
  using Mine::Mine;
};
struct C : std::string {
  using std::string::size;
  using std::string::string;
};
}`.replace(/^/, "#include <string>\n"));
    expect(lines(model, /^using/)).toEqual([
      "using x -> f::A::x", "using operator() -> f::A::operator()", "using nothing -> ?", "using y -> ?", "using y -> ?", "using Mine (constructors) -> ?",
      "using size -> ?", "using string (constructors) -> ?",
    ]);
  });
});

it("does not say that @} closes an @name without braces", () => {
  const model = modelOf("namespace f {\n/// @name N\n\nstruct A {\n  /// @}\n  int x;\n};\n}");
  expect(problems(model)).toEqual(["group-unbalanced a.hpp:5 @} without @{"]);
});

it("shows the blocks of an undocumented namespace, but not those of hidden classes and other namespaces", () => {
  const block = (name: string): string => `/// @name ${name}\n/// @{\n\n/// Go.\nvoid go();\n/// @}\n`;
  const model = modelOf(`namespace f {\n${block("Open")}/// @internal\nstruct A {\n${block("Hidden")}};\n}\nnamespace other {\n${block("Elsewhere")}}`, { include: { undocumented: false } });
  expect(Object.values(model.namedSections).map(({ title }) => title)).toEqual(["Open"]);
});

it("can handle names that every JavaScript object has", () => {
  const model = modelOf(`/// @defgroup constructor Group
/// @defgroup __proto__ Other
/// @ingroup constructor
namespace f {
/// @name valueOf
/// @{

/// \`toString\`, hasOwnProperty() and @ref constructor.
/// @ingroup __proto__
struct toString { operator toString(); int constructor; };
/// @ingroup constructor
void hasOwnProperty(int valueOf);
/// @ingroup toString
void __proto__();
/// @}
}
namespace constructor { int toString; }
/// @ref __proto__
void valueOf();`, { namespaces: ["::"], families: { names: false } });
  expect(Object.keys(model.pages)).toEqual([
    "f", "f/toString", "f/hasOwnProperty", "f/__proto__", "constructor", "valueOf", "topics/constructor", "topics/__proto__", "global",
  ]);
  // `constructor` is a group and a namespace. As in Doxygen, @ref means the group.
  expect(lines(model, /^(#|:)/)).toEqual([
    ": `toString`, {hasOwnProperty() -> f/hasOwnProperty#hasOwnProperty} and {Group -> topics/constructor}.", "#operator-toString operator toString",
    "#constructor constructor", "#hasOwnProperty hasOwnProperty", "#__proto__ __proto__", "#toString toString",
    "#valueOf valueOf", ": {Other -> topics/__proto__}",
  ]);
  expect(problems(model).filter((problem) => !problem.startsWith("clang-error"))).toEqual([
    "unresolved-link a.hpp:13 There is no group toString",
  ]);
  expect(Object.keys((JSON.parse(JSON.stringify(model)) as Model).groups)).toEqual(["constructor", "__proto__"]);
});

describe("documentation", () => {
  it("of several comments is joined, without saying anything twice", () => {
    const model = modelOf(`namespace f {
/// Go [K].
///
/// @return One.
/// @retval 0 Good.
/// @throws E Bad.
int go();
/// Went [Pa].
/// @return Two [K].
/// @retval 0 Good.
/// @retval 1 Worse.
/// @throws E Bad.
/// @throws F Worst.
inline int go() { return 0; }
/// @return Only here.
int to();
/// @return Only here.
inline int to() { return 0; }
/// Size [K].
extern int size;
/// Again [Pa].
extern int size;
}`);
    expect(lines(model, /^([:|]|returns|retval|throws)/)).toEqual([
      ": Size. [K]", "| Again. [Pa]", ": Go [K].", "| Went [Pa].", "returns One. / Two. [K]", "retval 0: Good.", "retval 1: Worse.",
      "throws E: Bad.", "throws F: Worst.", "returns Only here.",
    ]);
  });

  it("that is copied loses its anchors, and gives way to what is there", () => {
    const model = modelOf(`namespace f {
/// Size [K]. @anchor here
///
/// See @ref here.
extern int size;
/// @copydoc size
extern int other;
/// @copydoc size
void go();
/// All.
/// @retval 0 Good.
/// @throws E Bad.
int all();
/// @copydoc all
/// @retval 1 Own.
/// @throws F Own.
int own();
/// @copydoc all
int none();
/// Text.
/// @copydoc other
void text();
}`);
    expect(lines(model, /^([:|]|retval|throws)/)).toEqual([
      ": Size [K]. (anchor here)", "| See {here -> f#here}.", ": Size [K].", "| See {here -> f#here}.", ": Size [K].", "| See {here -> f#here}.",
      ": All.", "retval 0: Good.", "throws E: Bad.", ": All.", "retval 1: Own.", "throws F: Own.", ": All.", "retval 0: Good.", "throws E: Bad.",
      ": Text.", "| Size [K].", "| See {here -> f#here}.",
    ]);
  });

  it("is not copied when only an overload would tell which one", () => {
    const model = modelOf("namespace f {\n/// A.\nvoid go(int);\n/// B.\nvoid go(char);\n/// @copydoc go\nextern int size;\n}");
    expect(problems(model)).toEqual(["unresolved-link a.hpp:6 Nothing copied: go means several symbols"]);
  });

  it("next to a parameter can have several paragraphs and a table", () => {
    const model = modelOf(`namespace f {
void go(int a /**< @note Only a note. */);
/// | \`go\` | b |
/// |-|-|
/// | c | go() |
///
/// > See go().
///
/// @par Title
/// Not [a link](https://example.org), but [go](@ref go "Go").
void to();
}`);
    expect(lines(model, /^(param|table|quote|par)/)).toEqual([
      "param a: note: Only a note.", "table {`go` -> f/go#go} | b", "table c | {go() -> f/go#go}", "quote | See {go() -> f/go#go}.",
      "par (Title): Not [a link](https://example.org), but {go -> f/go#go}.",
    ]);
  });

  it("takes default values from any declaration", () => {
    const model = modelOf("namespace f {\ntemplate <class T = int> void go(T x);\ntemplate <class T> void go(T x = 1);\n/// This.\ntemplate <class T> void go(T x) {}\n}");
    const go = Object.values(model.symbols).find(({ name }) => name === "go") as Symbol;
    expect([go.params[0]?.default, go.templateParams[0]?.default]).toEqual([[{ kind: "text", text: "1" }], [{ kind: "text", text: "int" }]]);
  });
});

describe("links", () => {
  it("don't lead anywhere when a label or a symbol has several meanings", () => {
    const model = modelOf(`/// @defgroup go Go
/// @defgroup twice Title \`x\`
namespace f {
/// See @ref go, @ref twice "it", @ref twice and @ref here.
void go();
/// @anchor here A.
int a;
/// @anchor here B.
int b;
/// @name Block
/// @anchor inside C.
/// @{

int c;
/// @}
/// See @ref inside and @ref hidden.
int d;
}
/// @name Nowhere
/// @anchor hidden D.
`);
    expect(lines(model, /See/)).toEqual([
      ": See {inside -> f#inside} and {hidden ?}.", ": See {Go -> topics/go}, {it -> topics/twice}, {Title `x` -> topics/twice} and {here ?}.",
    ]);
    expect(problems(model).filter((problem) => problem.startsWith("unresolved"))).toEqual([
      "unresolved-link a.hpp:4 here means several things",
      "unresolved-link a.hpp:16 hidden matches nothing",
    ]);
  });

  it("suggest full names", () => {
    const model = modelOf("namespace f {\nnamespace a { struct X {}; }\nnamespace b { struct X {}; }\n/// @ref X, @ref ++ and @ref f::Y\nvoid go();\n}");
    expect(model.problems.map(({ suggestion }) => suggestion)).toEqual([
      "Write the full name, such as f::a::X or f::b::X", "Correct the name, or put it in backticks if it needs no link",
      "Correct the name, or put it in backticks if it needs no link",
    ]);
  });

  it("look through bases that are found twice, and stop at unknown ones", () => {
    const model = modelOf(`namespace f {
struct Top { int top; };
struct Left : virtual Top {};
struct Right : virtual Top {};
/// \`top\` and \`nothing\`.
struct Bottom : Left, Right {};
/// \`top\`.
template <class T> struct Unknown : T {};
}`);
    expect(lines(model, /^:/)).toEqual([": {`top` -> f/Top#top} and `nothing`.", ": `top`."]);
  });

  it("prefer a class to its guides and to an alias with the same name", () => {
    const model = modelOf("namespace f {\ntemplate <class T> struct Box { Box(T); };\nBox(int) -> Box<int>;\ntypedef struct { } Old;\n/// `Box` and `Old`.\nvoid go();\n}");
    expect(lines(model, /^:/)).toEqual([": {`Box` -> f/Box} and {`Old` -> f/Old}."]);
  });

  it("find names in running text only where they stand alone", () => {
    const model = modelOf("namespace f {\nvoid go();\n/// go() a.go() go()() f::go go(1) x::go() *go()*\nvoid to();\n}");
    expect(lines(model, /^:/)).toEqual([
      ": {go() -> f/go#go} a.go() go()() {f::go -> f/go#go} go(1) x::go() *{go() -> f/go#go}*",
    ]);
  });
});

describe("pages", () => {
  it("of a nested namespace keep its full path, also when the outer one is hidden", () => {
    expect(Object.keys(modelOf("namespace a::b { void go(); }", { namespaces: ["a::b"] }).pages)).toEqual(["a/b", "a/b/go"]);
  });

  it("can be families by choice", () => {
    const source = "/// @defgroup g G\nnamespace f {\n/// @ingroup g\nvoid go();\n/// @name N\n/// @{\n\nvoid to();\n/// @}\n}";
    const kinds = (families: object): string[] => Object.values(modelOf(source, { families }).pages).map(({ path }) => path);
    expect(kinds({})).toEqual(["f", "f/go", "f/n", "topics/g"]);
    expect(kinds({ groups: ["g"] })).toEqual(["f", "f/g", "f/n"]);
    expect(kinds({ groups: "off", names: false })).toEqual(["f", "f/go", "f/to", "topics/g"]);
  });

  it("of families are in the scope around all members", () => {
    const model = modelOf(`/// @defgroup g G
namespace f {
namespace a { /** @ingroup g */ void go(); }
namespace b { /** @ingroup g */ void go(); }
}
/// @ingroup g
void go();
`, { namespaces: ["::"], families: { groups: ["g"] } });
    expect(Object.keys(model.pages)).toEqual(["f", "f/a", "g", "f/b", "global"]);
  });

  it("warn when an overload is outside the family of the others", () => {
    const model = modelOf("namespace f {\n/// @name N\n/// @{\n\n/// One.\nvoid go();\n/// @}\n/// Two.\nvoid go(int);\n}");
    expect(problems(model)).toEqual([
      "family-conflict a.hpp:9 This overload of f::go is shown in the family @name N, as another one is in it",
    ]);
  });

  it("have a place for a guide whose class has no documentation, and for things without any name", () => {
    const guide = modelOf("namespace f {\ntemplate <class T> struct Box { Box(T); };\n/// Text.\nBox(int) -> Box<int>;\n}", { include: { undocumented: false } });
    expect(lines(guide, /^#/)).toEqual(["#Box-deduction-guide Box"]);
    const model = modelOf("namespace f {\nstruct A { union { struct { }; }; };\n}");
    expect(lines(model, /^#/)).toEqual(["#union-anonymous (union)", "#struct-anonymous (struct)"]);
  });

  it("keep a namespace that is hidden inside a documented one apart from undocumented symbols", () => {
    const model = modelOf("namespace f {\nnamespace detail { int x; }\n/// Y.\nint y;\n}\nint z;", { include: { undocumented: false } });
    expect(lines(model, /^(hidden|= variable)/)).toEqual([
      "= variable f::y @4", "hidden internal-namespace f::detail", "hidden hidden-parent f::detail::x", "hidden outside-namespaces z",
    ]);
  });

  it("name anonymous things in the list of hidden ones", () => {
    expect(lines(modelOf("namespace { union { int x; }; }"), /^hidden/)).toEqual([
      "hidden outside-namespaces (namespace)", "hidden outside-namespaces (union)", "hidden outside-namespaces x",
    ]);
  });
});

it("no page is called index, which servers show for the folder", () => {
  const model = modelOf("int index;\nvoid Index();\nnamespace f {\nvoid index();\nstruct a { void index(); };\nnamespace index { struct index {}; }\n}", { namespaces: ["::"] });
  expect(Object.keys(model.pages).filter((path) => /(?:^|\/)index$/i.test(path))).toEqual([]);
  expect(Object.keys(model.pages)).toEqual(expect.arrayContaining(["Index-function", "f/index-function", "f/index-namespace", "f/index-namespace/index-class"]));
});

it("an @name block without members is reported, unless what is in it is hidden", () => {
  const model = modelOf(`#define F_ONLY 1
/// @name Top
/// Of nothing.
/// @{
/// @}
namespace f {
/// @name Empty
/// Of nothing.
/// @{
/// @}
/// @name Full
/// @{

int a;
/// @}
struct A {
  /// @name Gone
  /// Of nothing.
private:
  /// @name Hidden
  /// Of something hidden.
  int b;
};
namespace detail { struct B {
  /// @name Unseen
}; }
}`, { include: { private: false } });
  expect(problems(model)).toEqual([
    "orphan-comment a.hpp:2 The block @name Top has no members", "orphan-comment a.hpp:7 The block @name Empty has no members", "orphan-comment a.hpp:17 The block @name Gone has no members",
  ]);
});

it("an @name block has a message when nothing is in it, but not when it has a using declaration or code that is skipped", () => {
  const model = modelOf(`namespace f { struct Base { void go(); };
struct A : Base {
/// @name Inherited
/// @{
using Base::go;
/// @}
/// @name Windows
/// @{
#ifdef _WIN32
int handle;
#endif
/// @}
/// @name Empty
/// @{
/// @}
/// @name Last
};
struct P { int a; int b; };
/// @name Bindings
/// @{
auto [first, second] = P{1, 2};
/// @}
}`);
  expect(problems(model)).toEqual([
    "orphan-comment a.hpp:13 The block @name Empty has no members",
    "orphan-comment a.hpp:16 The block @name Last has no members",
    ...Array<unknown>(3).fill(expect.stringMatching(/^unhandled-declaration a.hpp:21 /)),
  ]);
});

it("a link to @ref with a title, or whose text is the id of a group, loses nothing", () => {
  const model = modelOf(`/// @defgroup core Basics
/// About.

namespace f {
/// See [core](@ref core "The best").
struct A {};
/// See [text](@ref A 'tooltip').
struct B {};
}`);
  expect(problems(model)).toEqual([]);
  expect(lines(model, /^: See/)).toEqual([": See {Basics -> topics/core}.", ": See {text -> f/A}."]);
});
