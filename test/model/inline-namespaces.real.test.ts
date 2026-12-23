/** Inline namespaces are left out of names, as in C++ (SPEC.md section 7.1), whatever version they stand for. */
import { describe, expect, it } from "vitest";
import { Names } from "../../src/core/guides/names.ts";
import type { Model } from "../../src/core/model.ts";
import { lines, modelOf, problems } from "../support/build.ts";

const link = (model: Model, name: string): string => {
  const found = new Names(model, ["f"]).link(name);
  return found.kind === "missing" ? found.message : [found.place.page, found.place.anchor].filter(Boolean).join("#");
};
const pages = (model: Model): string[] => Object.values(model.pages).map(({ path, title }) => `${path} ${title}`);

const versioned = (version: string): string => `
#define F_BEGIN namespace f { inline namespace ${version} {
#define F_END }}
F_BEGIN
/// A box: @ref f::Box, @ref f::${version}::Box, @ref ${version}::go, \`f::${version}::go\`, @ref f::${version} and @ref limit.
template <class T> struct Box { /** The size. */ int size; struct In {}; };
template <> struct Box<int> {};
int go();
int go(int);
int limit;
enum Color { red };
namespace sub { struct S {}; }
namespace detail { struct Hidden {}; }
F_END`;

describe("inline namespaces", () => {
  const model = modelOf(versioned("v1"));

  it("are in no name, title or address", () => {
    expect(pages(model)).toEqual([
      "f f", "f/sub f::sub", "f/Box f::Box", "f/Box/In f::Box::In", "f/Box-int f::Box<int>", "f/go f::go", "f/sub/S f::sub::S",
    ].sort((a, b) => pages(model).indexOf(a) - pages(model).indexOf(b)));
    expect(model.inlineNamespaces?.map(({ qualifiedName }) => qualifiedName)).toEqual(["f::v1"]);
    expect(lines(model, /^(> |= (variable|enum))/)).toEqual(expect.arrayContaining(["= variable f::limit @10", "= enumerator f::Color::red @11 #Color-red", "> f/go", "> f/Box"]));
    expect(Object.values(model.symbols).filter(({ qualifiedName }) => qualifiedName.includes("v1"))).toEqual([]);
    expect(problems(model)).toEqual([]);
  });

  it("can be named, or not", () => {
    expect(lines(model, /^: A box/)).toEqual([
      ": A box: {f::Box -> f/Box}, {f::v1::Box -> f/Box}, {v1::go -> f/go#go}, {`f::v1::go` -> f/go#go}, {f::v1 -> f} and {limit -> f#limit}.",
    ]);
    // The store of a server doesn't have the names of hidden symbols.
    for (const stored of [model, { ...JSON.parse(JSON.stringify(model)) as Model, suppressed: [] }]) {
      expect(["f::go", "f::v1::go", "go", "v1::go", "f::v1", "f::v1::Box::size", "f::Box::size", "f::limit", "f::v1::sub::S"].map((name) => link(stored, name)))
        .toEqual(["f/go#go", "f/go#go", "f/go#go", "f/go#go", "f", "f/Box#size", "f/Box#size", "f#limit", "f/sub/S"]);
      expect(new Names(stored, ["f"]).guess("f::v1::go")).toMatchObject({ kind: "found" });
    }
    expect(link(model, "f::detail::Hidden")).toBe("f::detail::Hidden is hidden, so nothing can link to it");
    expect(link(model, "f::v1::detail::Hidden")).toBe("f::v1::detail::Hidden is hidden, so nothing can link to it");
  });

  it("give the same addresses in every version", () => {
    const next = modelOf(versioned("v2"));
    const addresses = ({ pages: all }: Model): string[] => Object.values(all).flatMap(({ path, title, sections }) => [path, title, ...sections.map(({ title: name }) => name)]);
    expect(addresses(next)).toEqual(addresses(model));
  });

  it("stay where names collide, and ambiguity is reported", () => {
    const both = modelOf(`
namespace f { inline namespace v1 {
struct Twice {};
struct Once {};
void over(int);
} 
struct Twice { int x; };
void over(double);
/// Both @ref f::Twice, @ref f::v1::Twice, @ref f::over(int) and @ref f::Once.
void other();
}`);
    expect(pages(both).map((page) => page.split(" ")[0])).toEqual(expect.arrayContaining(["f/v1", "f/v1/Twice", "f/Twice", "f/v1/over", "f/over", "f/Once"]));
    expect(lines(both, /^: Both/)).toEqual([": Both {f::Twice ?}, {f::v1::Twice -> f/v1/Twice}, {f::over(int) -> f/v1/over#over} and {f::Once -> f/Once}."]);
    expect(problems(both)).toEqual(["unresolved-link a.hpp:9 f::Twice means several things: f::v1::Twice, f::Twice"]);
    expect(link(both, "f::Twice")).toBe("f::Twice means several things: f::v1::Twice, f::Twice");
  });

  it("are found when they are at the top, or in a header that is not documented", () => {
    const top = modelOf("inline namespace v1 { struct A {}; }\n/// See @ref v1 and @ref v1::A.\nvoid go();", { namespaces: ["::"] });
    expect(problems(top)).toEqual(["unresolved-link a.hpp:2 v1 is hidden, so nothing can link to it"]);
    const other = modelOf({ "a.hpp": '#include "b.h"\n/// Goes.\nvoid g::v1::go();\n', "b.h": "namespace g { inline namespace v1 { void go(); } }" }, { namespaces: ["::"] });
    expect(Object.values(other.symbols).map(({ qualifiedName }) => qualifiedName)).toEqual(["g::v1::go"]);
  });

  it("have a page when they are documented", () => {
    const documented = modelOf("namespace f {\n/// The first version.\ninline namespace v1 { struct Box {}; } }");
    expect(pages(documented)).toEqual(["f f", "f/v1 f::v1", "f/Box f::Box"]);
    expect(documented.inlineNamespaces).toBeUndefined();
  });

  it("can be nested, reopened without the word, and at the top", () => {
    const nested = modelOf(`
inline namespace top { inline namespace v1 { struct A {}; } }
namespace top::v1 { struct B {}; }
namespace f::inline v2 { struct C {}; }`, { namespaces: ["::"] });
    expect(pages(nested).map((page) => page.split(" ").at(-1))).toEqual(expect.arrayContaining(["A", "B", "f::C"]));
    expect(["A", "top::A", "v1::A", "top::v1::B", "f::v2::C"].map((name) => link(nested, name))).toEqual(["A", "A", "A", "B", "f/C"]);
  });

  it("can be what `namespaces` and `@namespace` mean", () => {
    const text = `namespace f { inline namespace v1 { namespace sub { struct A {}; } } struct B {}; }
/// @namespace f::sub
/// About it.`;
    const listed = modelOf(text, { namespaces: ["f::sub"] });
    expect(lines(listed, /^(page|:)/)).toEqual(['page namespace f/sub "f::sub"', ": About it.", 'page class f/sub/A "f::sub::A"']);
    expect(problems(listed)).toEqual([]);
    // The one around it is not documented, so it has no page to go to.
    expect(pages(modelOf(text, { namespaces: ["f::v1"] }))).toContain("f/v1/sub f::v1::sub");
  });

  it("have the descriptions of blocks where their members are", () => {
    const blocks = modelOf(`namespace f { inline namespace v1 {
/// @name Limits
/// Some @anchor there.
/// @{

int low;
/// @}
/// See @ref there.
struct A {};
} }`);
    expect(lines(blocks, /^: See/)).toEqual([": See {there -> f#there}."]);
  });

  it("are only those that are inline themselves", () => {
    const parts = modelOf("namespace f::inline ext::ut::inline v2 { struct A {}; }");
    expect(pages(parts)).toEqual(["f f", "f/ut f::ut", "f/ut/A f::ut::A"]);
    expect(problems(parts)).toEqual([]);
  });

  it("leave a comment before them to the namespace around them, if both start there", () => {
    for (const begin of ["#define F_BEGIN namespace f { inline namespace v1 {\n/// About f.\nF_BEGIN", "/// About f.\nnamespace f::inline v1 { inline namespace v2 {"]) {
      const model = modelOf(`${begin}\nstruct A {};\n}}`);
      expect(pages(model)).toEqual(["f f", "f/A f::A"]);
      expect(lines(model, /^:/)).toEqual([": About f."]);
    }
  });

  it("are left out of a class that a template befriends by its full name", () => {
    // As in nlohmann/json. Clang takes this for a new class, `f::Friend`.
    const model = modelOf(`namespace f { inline namespace v1 {
template <class T> struct Friend {};
template <class T> class Box { template <class> friend struct ::f::Friend; };
} }`);
    expect(pages(model).sort()).toEqual(["f f", "f/Box f::Box", "f/Friend f::Friend"]);
  });

  it("are left out of names in guides, also when they are hidden themselves", () => {
    const hidden = modelOf("namespace f { inline namespace v1 { namespace sub { struct A {}; } } }", { namespaces: ["f::sub"] });
    const names = new Names(hidden, ["f::sub"]);
    expect(["f::sub::A", "f::v1::sub::A", "A"].map((name) => names.link(name).kind)).toEqual(["found", "found", "found"]);
  });

  it("have a page when they are in a group", () => {
    const grouped = modelOf("/// @defgroup core Core\n/// About.\n\nnamespace f {\n/// @ingroup core\ninline namespace v1 { struct Box {}; } }");
    expect(pages(grouped)).toContain("f/v1 f::v1");
    expect(grouped.pages["topics/core"]?.children).toEqual(["f/v1"]);
  });
});
