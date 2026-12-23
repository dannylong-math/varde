/** Faults that a review of stages 3 to 6 found, by module. */
import { describe, expect, it } from "vitest";
import type { Model, Symbol } from "../../src/core/model.ts";
import { buildModel } from "../../src/core/build/build.ts";
import { lines, modelOf, problems, readSource } from "../support/build.ts";
import { processorTime } from "../support/time.ts";

const named = (model: Model, name: string): Symbol => Object.values(model.symbols).find(({ qualifiedName }) => qualifiedName === name) as Symbol;
const invariants = (model: Model): string[] => problems(model).filter((problem) => problem.startsWith("invariant"));

describe("attach", () => {
  it("gives the comment that opens a file to what follows the include guard", () => {
    const body = "\n\nnamespace f {\n/// Go.\nvoid go();\n}\n";
    for (const guard of ["#ifndef A_H\n#define A_H", "#if !defined(A_H)\n#  define A_H", "#if !defined A_H\n#define A_H // Guard."]) {
      const model = modelOf(`/// Opening.\n${guard}\n${body}#endif // A_H\n`);
      expect(lines(model, /^(= |:)/), guard).toEqual(["= namespace f @6-9", ": Opening.", "= function f::go() @8", ": Go."]);
    }
  });

  it("gives it to the file when an #include follows", () => {
    const model = modelOf("/// Opening.\n#ifndef A_H\n#define A_H\n#include <cstddef>\nnamespace f {\n/// Go.\nvoid go();\n}\n#endif\n");
    expect(lines(model, /^(= |:|file)/)).toEqual(["= namespace f @5-8", "= function f::go() @7", ": Go.", "file a.hpp", ": Opening."]);
  });

  it("still documents a macro that only looks like a guard", () => {
    const macros = (text: string): string[] => lines(modelOf(text), /^= macro/);
    expect(macros("/// Default.\n#ifndef F_SIZE\n#define F_SIZE 4\n#endif\n")).toEqual(["= macro F_SIZE @3"]);
    expect(macros("/// Flag.\n#ifndef F_FLAG\n#define F_FLAG\n#endif\nint x;\n")).toEqual(["= macro F_FLAG @3"]);
    expect(macros("/// Flag.\n#ifndef F_FLAG\n#define F_OTHER\n#endif\n")).toEqual(["= macro F_OTHER @3"]);
    expect(macros("int x;\n/// Flag.\n#ifndef F_FLAG\n#define F_FLAG\n#endif\n")).toEqual(["= macro F_FLAG @4"]);
    expect(macros("#ifndef A_H\n#define A_H ///< The guard.\n#endif\n")).toEqual(["= macro A_H @2"]);
  });

  it("does not take lines of a raw string for directives", () => {
    const model = modelOf(`namespace f {
/// A shader.
inline constexpr const char* shader = R"x(
#version 330
)" void main() {}
)x";
inline constexpr char quote = '"';
/// Next.
inline constexpr const char* text = "R\\"(";
}`);
    expect(invariants(model)).toEqual([]);
    expect(lines(model, /^:/)).toEqual([": A shader.", ": Next."]);
  });
});

it("gives a comment after a nested namespace to the inner one", () => {
  expect(lines(modelOf("namespace f::g { } ///< Inner.\n"), /^(=|:)/)).toEqual(["= namespace f @1", "= namespace f::g @1", ": Inner."]);
});

describe("visibility", () => {
  it("hides what is @internal, whatever other comments say", () => {
    const model = modelOf(`namespace f {
/// @internal
/// For us.
void one(int a ///< The a.
);
struct A {
  /// @internal
  void two();
};
/// At the definition.
inline void A::two() {}
/// Text.
/// @internal
/// Not this.
void three();
}
/// @internal
/// Helpers of this header.
namespace f {}
/// The library.
namespace f {}`);
    expect(lines(model, /^(hidden|= function|= method)/)).toEqual(["= function f::three() @15", "hidden internal-command f::one", "hidden internal-command f::A::two"]);
  });

  it("hides the guides and specialisations of a hidden template", () => {
    const model = modelOf(`namespace f {
/// @internal
template <class T> struct Box { Box(T); template <class U> struct In; };
Box(int) -> Box<int>;
/// For char.
template <> struct Box<char> { private: int own; public: int x; template <class U> struct In; };
template <> template <> struct Box<char>::In<int> { int y; };
/// @internal
template <class T> void go(T);
template <> void go<int>(int);
template <class T> struct Shown {};
template <> struct Shown<int> {};
}`, { include: { private: false } });
    expect(lines(model, /^(hidden|=)/)).toEqual([
      "= namespace f @1-13", "= struct f::Shown @11", "= struct f::Shown<int> @12",
      "hidden internal-command f::Box", "hidden hidden-parent f::Box::Box", "hidden hidden-parent f::Box::In", "hidden hidden-parent f::Box",
      "hidden hidden-parent f::Box<char>", "hidden private f::Box::own", "hidden hidden-parent f::Box::x", "hidden hidden-parent f::Box::In", "hidden hidden-parent f::Box::In<int>",
      "hidden hidden-parent f::Box::In::y", "hidden internal-command f::go", "hidden hidden-parent f::go<int>",
    ]);
  });

  it("leaves out the @name blocks of what is hidden, and their problems", () => {
    const model = modelOf(`namespace f {
namespace detail { struct Impl {
  /// @name Secret
  /// See @ref nothing and \\f$\\nope\\f$. @anchor secret
  /// @{

  void run();
  friend void shown(Impl);
  /// @}
}; }
class A {
  struct Deep {
    /// @name Deeper
    /// Text.

    friend void open();
  };
  /// @name Shown
  /// Text.
  /// @{

  int x;
  /// @}
};
/// @name Loose
/// Text.
}`, { include: { private: false } });
    expect(Object.values(model.namedSections).map(({ title }) => title)).toEqual(["Shown", "Loose"]);
    expect(named(model, "f::open").section).toBeNull();
    expect(problems(model)).toEqual(["orphan-comment a.hpp:25 The block @name Loose has no members"]);
    expect(JSON.stringify({ ...model, suppressed: [] })).not.toMatch(/Secret|Deeper/);
  });
});

describe("lookup", () => {
  it("finds the members of an unnamed class only when nothing is declared with it", () => {
    const model = modelOf(`namespace f {
void x();
struct A { struct { int x; } point; union { int y; }; /** \`x\` and \`y\`. */ void go(); };
struct { int size; } config;
void size();
/// \`size\`
void to();
}`);
    expect(lines(model, /^: /)).toEqual([": {`x` -> f/x#x} and {`y` -> f/A#y}.", ": {`size` -> f/size#size}"]);
  });

  it("is fast in a large namespace", () => {
    const count = 6000;
    const code = Array.from({ length: count }, (_, i) => `/// See go${(i * 7) % count}() and \`nullptr\`.\nvoid go${i}();`).join("\n");
    const { program, options } = readSource(`namespace f {\n${code}\n}`);
    // It took 15 s when each name was compared with everything in the namespace.
    expect(processorTime(() => {
      expect(lines(buildModel(program, options), /^: See/)).toHaveLength(count);
    })).toBeLessThan(5000);
  }, 600_000);
});

describe("addresses", () => {
  it("don't change because of an @anchor on another page", () => {
    const model = modelOf(`namespace f {
struct Box { int size; };
/// @anchor size Text.
void go();
/// @anchor to Text.
void to();
/// @anchor deep
/// @name Block
/// @{

void in();
/// @}
}`);
    expect(lines(model, /^#/)).toEqual(["#size size", "#go go", "#to-function to", "#in in"]);
  });

  it("of members of specialisations don't depend on their order", () => {
    const anchors = (...members: string[]): Record<string, string | null | undefined> => {
      const model = modelOf(`namespace f {\ntemplate <class T> struct A { void go(); };\n${members.join("\n")}\n}`);
      return Object.fromEntries(Object.values(model.symbols).filter(({ kind }) => kind === "method")
        .map(({ id, signature }) => [signature.map(({ text }) => text).join(""), model.placements[id]?.anchor]));
    };
    const [one, two] = ["template <> void A<int>::go();", "template <> void A<char>::go();"] as const;
    expect(anchors(one, two)).toEqual(anchors(two, one));
    expect(anchors(one, two)).toEqual(anchors(one, `/// Text.\n${two}`));
  });

  it("of partial specialisations with constraints don't depend on their order after the first two", () => {
    const paths = (order: readonly number[]): string[] => {
      const list = order.map((i) => `template <class T> requires (sizeof(T) > ${i}) struct A<T*> {};`);
      return Object.keys(modelOf(`namespace f {\ntemplate <class T> struct A {};\n${list.join("\n")}\n}`).pages);
    };
    const all = paths([1, 2, 3, 4]);
    expect(all.slice(3)).toEqual([expect.stringMatching(/^f\/A-T-ptr-class$/), expect.stringMatching(/-class-[0-9a-f]{8}$/), expect.stringMatching(/-class-[0-9a-f]{8}$/)]);
    expect(paths([1, 2, 4, 3]).toSorted()).toEqual(all.toSorted());
  });

  it("are short enough for a file name", () => {
    const long = `std::integral_constant<int, ${"1 + ".repeat(100)}1>`;
    const model = modelOf(`#include <type_traits>\nnamespace f {\ntemplate <class T> struct A {};\ntemplate <> struct A<${long}> {};\ntemplate <> struct A<const ${long}> {};\n}`);
    const [, , ...special] = Object.keys(model.pages);
    expect(special).toHaveLength(2);
    for (const path of special) expect(path).toMatch(/^f\/A-.{1,90}-[0-9a-f]{8}$/);
  });
});

describe("documentation", () => {
  it("keeps what is said about several parameters for those that have no other description", () => {
    const model = modelOf(`namespace f {
/// Source.
/// @param x, y Both.
void source(int x, int y);
/// @param x Own.
/// @copydoc source
void copies(int x, int y);
/// Joined.
/// @param x First.
void joined(int x, int y);
/// @param x, y Second.
inline void joined(int x, int y) {}
}`);
    expect(lines(model, /^param /)).toEqual(["param x, y: Both.", "param y: Both.", "param x: Own.", "param x: First.", "param y: Second."]);
    expect(problems(model)).toEqual(["param-mismatch a.hpp:11 x is also described in line 9 of a.hpp, and only that is shown"]);
  });

  it("reports a second description that was copied from another file at the comment that copies it", () => {
    const model = modelOf({
      "a.hpp": "#include <big.hpp>\nnamespace f {\n/// Go.\n/// @param x One.\nvoid go(int x);\n/// @copydoc source\ninline void go(int x) {}\n}\n",
      "big.hpp": `${"\n".repeat(500)}namespace f {\n/// Source.\n/// @param x Two.\nvoid source(int x);\n}\n`,
    });
    expect(model.problems).toMatchObject([{ rule: "param-mismatch", file: "a.hpp", line: 6, column: 5 }]);
    expect(problems(model)).toEqual(["param-mismatch a.hpp:6 x is also described in line 4 of a.hpp, and only that is shown"]);
  });

  it("does not name a line of another file as the first description", () => {
    const model = modelOf({
      "a.hpp": "#include <big.hpp>\nnamespace f {\n/// @copydoc source\nvoid go(int x);\n/// Go.\n/// @param x One.\ninline void go(int x) {}\n}\n",
      "big.hpp": `${"\n".repeat(500)}namespace f {\n/// Source.\n/// @param x Two.\nvoid source(int x);\n}\n`,
    });
    expect(problems(model)).toEqual(["param-mismatch a.hpp:6 x is also described in line 3 of a.hpp, and only that is shown"]);
  });

  it("copies from several sources in the order of the comment", () => {
    const model = modelOf(`namespace f {
/// A.
///
/// More a.
/// @param x From a.
/// @return Result a.
int a(int x);
/// B.
///
/// More b.
/// @param y From b.
/// @return Result b.
int b(int y);
/// @copydoc a
/// @copydoc b
/// @param z Own.
int c(int x, int y, int z);
}`);
    expect(lines(model, /^([:|]|param|returns)/).slice(-8)).toEqual([
      ": A.", "| More a.", "| B.", "| More b.", "param x: From a.", "param y: From b.", "param z: Own.", "returns Result a.",
    ]);
  });

  it("is not copied from an overload without parameters to something that is no function", () => {
    const model = modelOf("namespace f {\n/// A.\nvoid go();\n/// B.\nvoid go(int);\n/// @copydoc go\nextern int size;\n}");
    expect(problems(model)).toEqual(["unresolved-link a.hpp:6 Nothing copied: go means several symbols"]);
  });

  it("of a group can be copied from a function, without its parameters", () => {
    const model = modelOf("/// @defgroup g G\n/// @copydoc f::go\nnamespace f {\n/// Goes.\n///\n/// Far.\n/// @param x It.\nvoid go(int x);\n}");
    expect(lines(model, /^([:|]|param )/)).toEqual([": Goes.", "| Far.", "param x: It.", ": Goes.", "| Far."]);
  });

  it("keeps the names of parameters in declarations that contradict each other", () => {
    const model = modelOf('namespace f {\n/// Goes.\nextern "C" void go();\n/// @param x It.\nextern "C" void go(int x);\n}');
    expect(lines(model, /^param /)).toEqual(["param x: It."]);
    expect(problems(model)).toEqual(["clang-error a.hpp:5 conflicting types for 'go'"]);
  });

  it("uses the names of the parameters that are shown", () => {
    const model = modelOf(`namespace f {
struct A { void out(int n, int m = 1); void unnamed(int); template <class T> void type(T); };
/// \`m\`
/// @param m The first.
/// @param n The second.
inline void A::out(int m, int n) {}
/// @param x It.
inline void A::unnamed(int x) {}
/// @tparam U It.
/// @param y This.
template <class U> void A::type(U y) {}
}`);
    const [out, unnamed, type] = ["out", "unnamed", "type"].map((name) => named(model, `f::A::${name}`)) as [Symbol, Symbol, Symbol];
    expect(out.docs?.params.map(({ names }) => names)).toEqual([["n"], ["m"]]);
    expect([unnamed.params[0]?.name, unnamed.docs?.params[0]?.names]).toEqual(["x", ["x"]]);
    expect([type.templateParams[0]?.name, type.docs?.tparams[0]?.names, type.docs?.params[0]?.names]).toEqual(["T", ["T"], ["y"]]);
    expect(problems(model)).toEqual([]);
  });

  it("says nothing twice when the comments share only a part", () => {
    const model = modelOf(`namespace f {
/// Goes.
void go();
/// Goes.
///
/// Takes a while.
inline void go() {}
/// Size.
///
/// Fixed.
extern int size;
/// Other size.
///
/// Fixed.
extern int size;
}`);
    expect(lines(model, /^[:|]/)).toEqual([": Size.", "| Fixed.", "| Other size.", ": Goes.", "| Takes a while."]);
  });

  it("can write a pack with its dots", () => {
    const model = modelOf(`namespace f {
/// Pack.
/// @tparam Args... Types.
/// @param args... All.
template <class... Args> void pack(Args... args);
/// One.
/// @param one... It.
void one(int one);
}
/// Log.
/// @param args... All.
#define F_LOG(args...) args`);
    expect(lines(model, /^t?param /)).toEqual(["tparam Args: Types.", "param args: All.", "param one...: It.", "param args: All."]);
    expect(problems(model)).toEqual(["param-mismatch a.hpp:7 f::one has no parameter one..."]);
  });
});

describe("links", () => {
  it("lead to a group or anchor when only a hidden symbol has the same name", () => {
    const model = modelOf("/// @defgroup pressure Pressure\nnamespace f {\nvoid pressure();\n/// See @ref pressure.\nvoid go();\n}", { include: { undocumented: false } });
    expect(lines(model, /^:/)).toEqual([": See {Pressure -> topics/pressure}."]);
    expect(problems(model)).toEqual([]);
  });

  it("lead to an anchor in the comment of a requirement", () => {
    const model = modelOf("namespace f {\ntemplate <class T> concept C = requires(T t) {\n  /// It has a size. @anchor size\n  t.size();\n};\n/// See @ref size.\nvoid go();\n}");
    expect(lines(model, /^: See/)).toEqual([": See {size -> f/C#size}."]);
  });
});

it("warns when a variable has two markers of families", () => {
  const model = modelOf(`/// @defgroup top Top
/// @defgroup g G
/// @ingroup top
namespace f {
/// @name N
/// @{

/// A.
/// @ingroup g
extern int a;
void go();
/// @}
}`);
  expect(problems(model)).toEqual(["family-conflict a.hpp:10 f::a is in two families, @name N and @ingroup g. The first one is used"]);
});

it("names the header with the declaration, not the one with the inline definition", () => {
  const { program, options } = readSource({
    "api.hpp": '#pragma once\nnamespace f { void go(); struct A; }\n#include "a_impl.hpp"\n',
    "a_impl.hpp": "#pragma once\nnamespace f {\n/// Goes.\ninline void go() {}\n/// A.\nstruct A {};\n/// Only here.\ninline void only() {}\n}\n",
  });
  const model = buildModel(program, options);
  expect(["f::go", "f::A", "f::only"].map((name) => named(model, name).include)).toEqual(["api.hpp", "a_impl.hpp", "a_impl.hpp"]);
  expect(named(model, "f::go").location.file).toBe("a_impl.hpp");
});

it("knows the classes that a function is a friend of, wherever it is declared too", () => {
  const model = modelOf(`namespace f {
class Wall { friend void swap(Wall&, Wall&); friend void inner(Wall) {} friend class Later; int x; };
class Roof { friend void swap(Wall&, Wall&); int x; };
namespace detail { class Hidden { friend void swap(Wall&, Wall&); }; }
/// Swaps two walls.
void swap(Wall& a, Wall& b);
void alone(Wall);
class Later {};
}`);
  const friends = (name: string) => named(model, name).friendOf?.map((id) => model.symbols[id]?.qualifiedName);
  expect(["f::swap", "f::inner", "f::alone", "f::Later"].map(friends)).toEqual([["f::Wall", "f::Roof"], ["f::Wall"], undefined, undefined]);
});
