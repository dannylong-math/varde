import { beforeAll, describe, expect, it } from "vitest";
import { modelOf } from "../../../test/support/build.ts";
import { fugacityOptions } from "../../../test/support/fugacity.ts";
import { fugacity } from "../../../test/support/tools.ts";
import { loadModel } from "../../load/load.ts";
import type { Model, Symbol } from "../model.ts";
import { Names } from "./names.ts";

const HEADER = `
namespace out { struct Other { int x; }; }
namespace f {
/// Area.
double area(double r);
double area(double w, double h);
/// Nothing.
void go();
void go(int n);
struct status {};
void status();
struct Base { int shared; private: int secret; };
template <class T> struct Box : Base {
  T& at(int i);
  const T& at(int i) const;
  bool operator==(const Box& other) const;
  T operator()(int i);
  struct Node { int next; };
};
template <> struct Box<int> { int only; };
enum class Color { red };
enum Old { gold };
union { int left; float right; } both;
namespace g { struct Box {}; void deep(); }
namespace h { void deep(); }
using Matrix = out::Other;
struct Path : out::Other { int own; };
struct Longer : Path {};
struct Known : Base {};
namespace detail { struct Hidden { int inner; }; template <class T> struct Trick {}; template <> struct Trick<int> { struct In {}; }; union { int nameless; }; }
}
`;

let model: Model;
let names: Names;
beforeAll(() => {
  // Through JSON, as in Astro's content store.
  model = JSON.parse(JSON.stringify(modelOf(HEADER, { include: { private: false } }))) as Model;
  names = new Names(model, ["f"]);
});

/** `page#anchor`, or what is wrong. */
const link = (name: string): string => {
  const found = names.link(name);
  return found.kind === "missing" ? `${found.message}. ${found.suggestion}` : `${found.place.page}${found.place.anchor === null ? "" : `#${found.place.anchor}`}`;
};
const guess = (code: string): string | null => {
  const found = names.guess(code);
  return found?.kind === "missing" ? `${found.message}. ${found.suggestion}` : found && link(code);
};

describe("links by name", () => {
  it("lead to classes, members, operators and enumerators", () => {
    expect(["f::Box", "::f::Box", "Box", "f::Box<T>", "f::Box<double>", "f::Box<int>", "f::Box<int>::only", "f::Box::Node", "f::Box::Node::next"].map(link)).toEqual([
      "f/Box", "f/Box", "f/Box", "f/Box", "f/Box", "f/Box-int", "f/Box-int#only", "f/Box/Node", "f/Box/Node#next",
    ]);
    expect(["f::Box::operator==", "f::Box::operator()", "f::Box::operator()(int)", "f::Color::red", "f::gold", "f::Old::gold", "f"].map(link)).toEqual([
      "f/Box#operator-eq", "f/Box#operator-call", "f/Box#operator-call", "f#Color-red", "f#Old-gold", "f#Old-gold", "f",
    ]);
    // From a base class.
    expect(link("f::Box::shared")).toBe("f/Base#shared");
  });

  it("lead to all overloads, or to the one with these parameters", () => {
    expect(["f::area", "f::area()", "f::Box::at", "f::go"].map(link)).toEqual(["f/area#area", "f/area#area", "f/Box#at", "f/go#go"]);
    const one = ["f::area(double)", "f::area(double, double)", "f::Box::at(int) const", "f::go(void)", "f::go(int)"].map(link);
    expect(new Set(one).size).toBe(5);
    for (const place of one) expect(place).toMatch(/#(area|at|go)-[\da-f]{8}$/);
  });

  it("say what is wrong, and what could be meant", () => {
    expect(link("f::Bx")).toBe("f::Bx matches nothing. Correct the name, or write it without a link");
    expect(link("f::Node")).toBe("f::Node matches nothing. Write the full name, such as f::Box::Node");
    expect(link("f::detail::Hidden")).toContain("f::detail::Hidden is hidden, so nothing can link to it");
    expect(link("f::Base::secret")).toContain("is hidden");
    expect(link("f::area(int)")).toBe("f::area(int) matches nothing. Write one of these: f::area(double), f::area(double, double)");
    expect(link("f::Box::at(char)")).toContain("Write one of these: f::Box::at(int), f::Box::at(int) const");
    expect(link("f::nope(int)")).toContain("Correct the name");
    expect(link("out::Other")).toContain("is not in one of `namespaces`");
    // As if it were written in each of the documented namespaces.
    const both = new Names(model, ["f::g", "f::h"]);
    expect(both.link("deep")).toMatchObject({ kind: "missing", message: "deep means several things: f::g::deep, f::h::deep" });
  });
});

describe("inline code", () => {
  it("is a link when it is a full name, also of a call", () => {
    for (const code of ["f::Box", "f::Box<double>", "f::area()", "f::area(r, h)", "::f", "f::Box::operator=="]) expect(names.guess(code), code).toMatchObject({ kind: "found" });
  });

  it("is left alone when it could be anything", () => {
    for (const code of ["Box", "area()", "x = f::area(1)", "f::area_*", "std::vector", "F::Box", "a::b::c", "f::detail::Hidden", "f::detail::gone", "f::Box{1}", "f", ""]) expect(guess(code), code).toBeNull();
  });

  it("is left alone when it can be in a class that the model doesn't have", () => {
    for (const code of ["f::Matrix::Scalar", "f::Path::push_back", "f::Longer::push_back(1)", "f::area::x"]) expect(guess(code), code).toBeNull();
    expect(guess("f::Path::own")).toBe("f/Path#own");
    expect(guess("f::Known::nope")).toContain("matches nothing");
  });

  it("is a mistake when only its beginning exists", () => {
    expect(guess("f::Bx")).toBe("f::Bx matches nothing. Correct the name, or write <code>f::Bx</code> if it is right");
    expect(guess("f::Node")).toBe("f::Node matches nothing. Write the full name, such as f::Box::Node");
    expect(guess("f::Box::nope")).toContain("matches nothing");
    expect(guess("f::nope(1)")).toContain("matches nothing");
    // C++ allows both.
    expect(guess("f::status")).toContain("f::status means several things: f::status");
  });
});

describe("embedded names", () => {
  const signatures = (name: string, overload?: number) => {
    const found = names.symbols(name, overload);
    return found.kind === "missing" ? `${found.message}. ${found.suggestion}` : found.ids.map((id) => model.symbols[id]?.signature.map(({ text }) => text).join(""));
  };
  it("stand for one symbol, or for all overloads in the order of the page", () => {
    expect(signatures("f::area")).toEqual(["double area(double r)", "double area(double w, double h)"]);
    expect(signatures("f::area", 2)).toEqual(["double area(double w, double h)"]);
    expect(signatures("f::area(double)")).toEqual(["double area(double r)"]);
    expect(signatures("f::go(void)")).toEqual(["void go()"]);
    expect(signatures("f::Box")).toEqual(["template <class T> struct Box : Base"]);
    expect(signatures("f::Box", 1)).toEqual(["template <class T> struct Box : Base"]);
  });
  it("must exist", () => {
    expect(signatures("f::area", 3)).toBe("f::area has no overload 3. Choose one from 1 to 2");
    expect(signatures("f::Color", 2)).toBe("f::Color has no overload 2. Leave the number out");
    expect(signatures("f::nope")).toContain("matches nothing");
  });
});

describe("where nobody knows what is hidden", () => {
  const CODE = `
namespace f {
struct Tree { int visible; private: struct Leaf { int x; }; };
struct Leaf { int y; };
template <class T> struct Box { void add(int); private: void add(double); };
namespace detail { struct Root { int z; }; }
}
namespace g { struct Root { int z; }; struct Sub : f::Tree {}; }
`;
  it("only full names are found, so that no link leads past something hidden", () => {
    const all = modelOf(CODE, { namespaces: ["f", "g"], include: { private: false } });
    const [known, strict] = [new Names(all, ["f::detail", "f", "g"]), new Names({ ...all, suppressed: [] }, ["f::detail", "f", "g"], true)];
    const pageOf = (found: ReturnType<Names["guess"]>) => (found?.kind === "found" ? `${found.place.page}#${found.place.anchor ?? ""}` : null);
    const NAMES = ["f::Tree", "::f::Tree", "f::Tree::visible", "f::Leaf", "g::Root::z", "f::Box", "f::Box::add", "f::Box::add(int)", "f::Box::add(double)", "Leaf", "Root", "Tree", "f::Box<int>", "f::Tree::Leaf", "f::detail::Root", "g::Sub::visible"];
    const found = NAMES.filter((name) => pageOf(strict.link(name)) !== null);
    expect(found).toEqual(NAMES.slice(0, 8));
    for (const name of found) expect(pageOf(strict.link(name)), name).toBe(pageOf(known.link(name)));
    for (const name of NAMES) expect([null, pageOf(known.guess(name))], name).toContain(pageOf(strict.guess(name)));
    expect(strict.link("Leaf")).toEqual({ kind: "missing", message: "Leaf is not a full name, and a page that a server makes can only link to those", suggestion: "Write f::Leaf" });
    expect(strict.guess("f::Tree")).toMatchObject({ kind: "found" });
    expect(strict.guess("f::nope")).toBeNull();
    expect(strict.guess("f::Box<int>")).toBeNull();
  });

  it("full names can have spaces, and be with or without inline namespaces", () => {
    const code = "namespace f { inline namespace v1 { struct Tree { operator bool() const; struct Leaf {}; }; template <class T> struct Box {}; template <> struct Box<const char*> { int size; }; } }";
    const strict = new Names({ ...modelOf(code), suppressed: [] }, ["f"], true);
    const names = ["f::Tree", "f::v1::Tree", "f::Tree::Leaf", "f::v1::Tree::Leaf", "f::Tree::operator bool", "f::Box<const char*>", "f::Box<const char *>::size"];
    expect(names.filter((name) => strict.link(name).kind !== "found")).toEqual([]);
    expect(names.filter((name) => strict.guess(name)?.kind !== "found")).toEqual([]);
    expect(strict.link("Tree")).toMatchObject({ kind: "missing", suggestion: "Write f::Tree" });
    expect(strict.link("v1::Tree").kind).toBe("missing");
  });
});

it("finds everything in Fugacity by its full name", () => {
  const options = fugacityOptions();
  const all = loadModel(options, fugacity());
  const found = new Names(all, options.namespaces);
  /** With the arguments of the specialisation that it is in. */
  const nameOf = ({ name, specializationArgs, parent }: Symbol): string => {
    const around = all.symbols[parent ?? ""];
    return `${around ? `${nameOf(around)}::` : ""}${name}${specializationArgs ?? ""}`;
  };
  const wrong = Object.values(all.symbols).filter((symbol) => {
    const { id } = symbol;
    const answer = found.link(nameOf(symbol));
    const { page, section } = all.placements[id] ?? {};
    return answer.kind === "missing" || answer.place.page !== page || (section !== null && answer.place.anchor !== section && answer.place.anchor !== all.placements[id]?.anchor);
  });
  expect(wrong.map(({ qualifiedName }) => qualifiedName)).toEqual([]);
  expect(all.suppressed.filter(({ qualifiedName }) => found.link(qualifiedName).kind === "found").map(({ qualifiedName }) => qualifiedName)).toEqual([]);
});
