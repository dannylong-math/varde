/** Which names lead where, and what to do about those that don't. A suggestion is only worth something when it works. */
import { describe, expect, it } from "vitest";
import { Names } from "../../src/core/guides/names.ts";
import type { Model } from "../../src/core/model.ts";
import { lines, modelOf, problems } from "../support/build.ts";

const suggestions = (model: Model): string[] => model.problems.map(({ message, suggestion }) => `${message}. ${suggestion}`);
const guide = (model: Model, name: string): string => {
  const found = new Names(model, ["f"]).link(name);
  return found.kind === "missing" ? `${found.message}. ${found.suggestion}` : [found.place.page, found.place.anchor].filter(Boolean).join("#");
};

describe("templates with specialisations", () => {
  const HEADER = `
#define AS(T, B) template <class C> struct format<T, C> : format<B, C> { format(); }
namespace f {
template <class T, class C = char> struct format { format() = delete; };
AS(short, int);
AS(long, int);
template <> struct format<int> { int size; };
/// See @ref format, @ref f::format and @ref format<int>.
void go();
}`;
  const model = modelOf(HEADER);

  it("are found by their name, which means the primary template", () => {
    expect(lines(model, /^: See/)).toEqual([": See {format -> f/format}, {f::format -> f/format} and {format<int> -> f/format-int}."]);
    expect(problems(model)).toEqual([]);
    expect(guide(model, "format")).toBe("f/format");
    expect(guide(model, "f::format<double>")).toBe("f/format");
  });

  it("have their arguments also when they come from a macro", () => {
    expect(Object.values(model.symbols).filter(({ kind, name }) => kind === "struct" && name === "format").map(({ specializationArgs }) => specializationArgs))
      .toEqual([null, "<short, C>", "<long, C>", "<int>"]);
    expect(guide(model, "f::format<long, C>")).toBe("f/format-long-C");
  });

  it("are listed when the template itself is not in the headers", () => {
    const apart = modelOf({
      "base/base.h": "namespace f { template <class T> struct format; template <class T> struct other; }",
      "a.hpp": `#include "base/base.h"
namespace f {
template <> struct format<int> {};
template <> struct format<char> {};
template <> struct other<char> {};
/// See @ref format and @ref other.
void go();
}`,
    });
    expect(suggestions(apart)).toEqual(["format means several things: f::format<int>, f::format<char>. Write the full name, such as f::format<int> or f::format<char>"]);
    expect(lines(apart, /^: See/)).toEqual([": See {format ?} and {other -> f/other-char}."]);
    expect(guide(apart, "f::format<int>")).toBe("f/format-int");
  });
});

it("links an enum or class that only a typedef names", () => {
  const model = modelOf("namespace f {\ntypedef enum { a } Mode;\ntypedef struct { int x; } Point;\n/// See @ref Mode, @ref f::Point and @ref Mode::a.\nvoid go();\n}");
  expect(problems(model)).toEqual([]);
  expect(lines(model, /^: See/)).toEqual([": See {Mode -> f#Mode-enum}, {f::Point -> f/Point} and {Mode::a -> f#Mode-enum-a}."]);
});

it("links conversions and qualified member functions", () => {
  const model = modelOf(`namespace f {
struct H {
  operator bool() const;
  operator const char*() const;
  int value() const &;
  int value() &&;
  int other();
};
/// See @ref H::operator bool, @ref H::operator const char* or @ref H::operator bool() const.
/// Both @ref H::value() const & and @ref H::value() &&.
/// And @ref H::other() & more.
void go();
}`);
  expect(problems(model)).toEqual([]);
  const [text = ""] = lines(model, /^: See/);
  for (const name of ["H::operator bool", "H::operator const char*", "H::operator bool() const", "H::value() const &", "H::value() &&", "H::other()"]) expect(text).toContain(`{${name} -> f/H#`);
  expect(text).toContain("} & more.");
  expect(problems(modelOf("namespace f {\n/// See @ref operator\nvoid go();\n}"))).toEqual(["unresolved-link a.hpp:2 operator matches nothing"]);
});

describe("suggestions", () => {
  it("name only what works", () => {
    const model = modelOf(`namespace f {
namespace a { struct X { X(); X(int); }; }
namespace b { struct X {}; }
namespace detail { struct Y {}; }
struct Y { struct Only {}; };
/// @ref X, @ref Only, @ref nope and @ref detail::Y.
void go();
}
`);
    expect(suggestions(model)).toEqual([
      "X matches nothing. Write the full name, such as f::a::X or f::b::X",
      "Only matches nothing. Write the full name, such as f::Y::Only",
      "nope matches nothing. Correct the name, or put it in backticks if it needs no link",
      "detail::Y is hidden, so nothing can link to it. Write the full name, such as f::Y",
    ]);
    for (const name of ["f::a::X", "f::b::X", "f::Y::Only", "f::Y"]) expect(guide(model, name)).toMatch(/^f\/\S+$/);
    // Another `f` is nearer here.
    const nested = modelOf("namespace f {\nnamespace g { struct X {}; }\nnamespace f {\n/// See @ref X.\nvoid go();\n}\n}");
    expect(suggestions(nested)).toEqual(["X matches nothing. Write the full name, such as ::f::g::X"]);
    expect(guide(model, "f::nope")).toBe("f::nope matches nothing. Correct the name, or write it without a link");
  });

  it("tell what is hidden from what `namespaces` leaves out", () => {
    const model = modelOf(`#define SECRET 1
namespace g { struct A {}; }
namespace f {
namespace detail { struct B {}; }
/// @ref g::A, @ref detail::B and @ref SECRET.
void go();
}`);
    expect(suggestions(model)).toEqual([
      "g::A is not in one of `namespaces`, so nothing can link to it. Add its namespace to `namespaces` in the options, or put it in backticks if it needs no link",
      "detail::B is hidden, so nothing can link to it. Correct the name, or put it in backticks if it needs no link",
      "SECRET is a macro without documentation, so nothing can link to it. Write a documentation comment before it, or put it in backticks if it needs no link",
    ]);
    expect(guide(model, "g::A")).toContain("not in one of `namespaces`");
    expect(new Names(model, ["f"]).guess("g::A")).toBeNull();
  });
});

it("links macros in backticks in guides, when they are documented", () => {
  const model = modelOf("/// Most.\n#define LIMIT 8\n/// Checks.\n#define CHECK(x) x\n#define OTHER 1\nnamespace f { int go; }");
  const guess = (code: string): unknown => new Names(model, ["f"]).guess(code);
  for (const code of ["LIMIT", "CHECK", "CHECK(x)", "CHECK(a > b)"]) expect(guess(code), code).toMatchObject({ kind: "found" });
  for (const code of ["OTHER", "go", "f", "NONE", "LIMIT<int>"]) expect(guess(code), code).toBeNull();
});
