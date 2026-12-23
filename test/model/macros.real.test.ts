/** Macros before and inside declarations: which declaration a comment is about, and what its signature shows. */
import { describe, expect, it } from "vitest";
import type { Symbol } from "../../src/core/model.ts";
import { modelOf, problems } from "../support/build.ts";
import { textOf } from "../../src/core/build/entities.ts";

const MACROS = `#define F_BEGIN namespace f { inline namespace v1 {
#define F_END }}
#define F_API
#define F_VISIBILITY(value) __attribute__((visibility(value)))
#define F_EXPORT F_VISIBILITY("default")
#define F_SINCE(major, minor)
#define F_PUSH _Pragma("GCC diagnostic push")
#define F_PRAGMA(x) _Pragma(#x)
#define F_ALIGN(n) __attribute__((aligned(n)))
#define F_CHECK [[nodiscard]]
`;

/** With the place of the macro at `~`. */
const DECLARATIONS: [name: string, code: string][] = [
  ["class template", "~template <class T> class Thing {}"],
  ["class template with a constraint", "~template <class T> requires (sizeof(T) > 1) class Thing {}"],
  ["class", "~class Thing {}"],
  ["class, inside of it", "class ~Thing {}"],
  ["struct", "~struct Thing {}"],
  ["union", "~union Thing { int x; }"],
  ["enum", "~enum Thing { one }"],
  ["scoped enum", "~enum class Thing { one }"],
  ["alias", "~using Thing = int"],
  ["alias template", "~template <class T> using Thing = T"],
  ["typedef", "~typedef int Thing"],
  ["variable", "~extern int Thing"],
  ["variable, inside of it", "extern ~int Thing"],
  ["variable template", "~template <class T> constexpr int Thing = 1"],
  ["concept", "~template <class T> concept Thing = true"],
  ["function", "~int Thing(int x)"],
  ["function template", "~template <class T> T Thing(T x)"],
  ["friend", "struct Other { ~friend int Thing(Other) { return 1; } }"],
];
const SCOPES: [name: string, begin: string, end: string][] = [["a namespace", "namespace f {", "}"], ["a namespace from a macro", "F_BEGIN", "F_END"]];

function thing(begin: string, code: string, end: string): { symbol: Symbol; found: string[] } {
  const comment = "/** Of the thing. */";
  const at = code.startsWith("struct Other { ") ? "struct Other { ".length : 0;
  const model = modelOf(`${MACROS}${begin}\nstruct First {};\n${code.slice(0, at)}${comment}\n${code.slice(at)};\n${end}\n`);
  const symbol = Object.values(model.symbols).find(({ name }) => name === "Thing") as Symbol;
  const others = Object.values(model.symbols).filter((other) => other.docs && other !== symbol);
  expect(others.map(({ qualifiedName }) => qualifiedName)).toEqual([]);
  // Clang warns about attributes that have no effect there.
  return { symbol, found: problems(model).filter((problem) => !/^(param-missing|clang-error)/.test(problem)) };
}

/** Without its places, which the macro moves, and its comment. */
const parts = (symbol: Symbol): unknown =>
  JSON.parse(JSON.stringify(symbol, (key, value: unknown) => (["range", "location", "docs"].includes(key) ? undefined : value)));

describe.each(SCOPES)("in %s, a comment is about the declaration after", (_, begin, end) => {
  describe.each(DECLARATIONS)("%s", (__, code) => {
    // C++ has no attributes in front of these.
    const noAttributes = /^~(template|using)/.test(code);
    it.each(["F_API", ...(noAttributes ? [] : ["F_EXPORT"]), "F_PUSH", "F_PRAGMA(GCC diagnostic pop)", '_Pragma("GCC diagnostic push")'])("%s, which is not shown", (macro) => {
      const { symbol, found } = thing(begin, code.replace("~", `${macro} `), end);
      expect(found).toEqual([]);
      expect(symbol.docs?.brief).toEqual([{ type: "text", text: "Of the thing." }]);
      const plain = thing(begin, code.replace("~", ""), end).symbol;
      expect(parts(symbol)).toEqual(parts(plain));
    });

    // It may say something, so it stays.
    it("F_SINCE(1, 2), which is shown", () => {
      const { symbol, found } = thing(begin, code.replace("~", "F_SINCE(1, 2) "), end);
      expect(found).toEqual([]);
      expect(symbol.docs?.brief).toEqual([{ type: "text", text: "Of the thing." }]);
      const plain = thing(begin, code.replace("~", ""), end).symbol;
      const names = ({ templateParams }: Symbol): (string | null)[] => templateParams.map(({ name }) => name);
      expect(names(symbol)).toEqual(names(plain));
      expect(symbol.constraints).toEqual(plain.constraints);
      expect(textOf(symbol.signature).replace("F_SINCE(1, 2) ", "")).toBe(textOf(plain.signature));
      expect(textOf(symbol.signature)).toContain("F_SINCE(1, 2) ");
    });
  });
});

it("attributes in front of a class or function stay, and don't hide its template header", () => {
  const model = modelOf(`${MACROS}namespace f {
/// A.
F_ALIGN(8) struct A {};
/// B.
__extension__ union B { int x; };
/// C.
F_CHECK int c();
/// D.
F_SINCE(1, 2) F_CHECK F_API int d(int F_API x);
}`);
  expect(Object.values(model.symbols).filter(({ docs }) => docs).map(({ signature, attributes }) => [textOf(signature), attributes])).toEqual([
    ["F_ALIGN(8) struct A", ["F_ALIGN(8)"]],
    ["__extension__ union B", ["__extension__"]],
    ["F_CHECK int c()", ["F_CHECK"]],
    ["F_SINCE(1, 2) F_CHECK int d(int x)", ["F_SINCE(1, 2)", "F_CHECK"]],
  ]);
});

it("attributes before the keyword of a class belong to it", () => {
  // Clang ignores them there, but reads on.
  const model = modelOf("namespace f {\n/// About it.\n[[deprecated]] struct A {};\n}");
  expect(Object.values(model.symbols).filter(({ docs }) => docs).map(({ signature }) => textOf(signature))).toEqual(["[[deprecated]] struct A"]);
});

it("a namespace that a macro opens starts there, also after a macro that says something elsewhere", () => {
  const model = modelOf(`${MACROS}#define F_GCC(x)\nF_GCC(push)\nF_BEGIN\nstruct A {};\nF_END`);
  expect(Object.values(model.symbols).filter(({ kind }) => kind === "namespace").map(({ signature }) => textOf(signature))).toEqual(["F_BEGIN"]);
  expect(problems(model)).toEqual([]);
});

describe("a comment never goes to what opened before it", () => {
  it.each([
    ["a namespace", "F_BEGIN\n/// Of nothing.\nF_END", "No declaration that can be documented follows this comment"],
    ["a namespace, with ///<", "F_BEGIN\n///< Of nothing.\nF_END", "There is no declaration before this comment that it can document"],
    ["an anonymous namespace", "#define F_ANONYMOUS namespace {\nnamespace f { F_ANONYMOUS\n/// Of nothing.\n}}", "No declaration that can be documented follows this comment"],
    ["a class", "#define F_OPEN(n) struct n {\nnamespace f { F_OPEN(A)\n/// Of nothing.\n}; }", "This comment is inside f::A, but not next to a declaration"],
    ["a function", "#define F_OPEN(n) inline void n() {\nnamespace f { F_OPEN(go)\n/// Of nothing.\n} }", "This comment is inside f::go, but not next to a declaration"],
  ])("%s", (_, code, message) => {
    const model = modelOf(`${MACROS}${code}\nnamespace f { int other; }`);
    expect(Object.values(model.symbols).filter(({ docs }) => docs)).toEqual([]);
    expect(problems(model).map((problem) => problem.replace(/^(\S+) \S+ /, "$1 "))).toEqual([`orphan-comment ${message}`]);
  });

  it("but it may stand between the keyword and the bracket", () => {
    const model = modelOf("namespace /** Of f. */ f {}\nstruct /** Of A. */ A {};\nstruct B /** Of B. */ {};\nstruct /** Of the class. */ {} x;", { namespaces: ["::"] });
    expect(problems(model)).toEqual([]);
    expect(Object.values(model.symbols).filter(({ docs }) => docs)).toHaveLength(4);
  });
});

describe("the meaning of a macro is the one where it is used", () => {
  const signatures = (code: string): string[] => {
    const model = modelOf(`namespace f {}\n${code}`, { namespaces: ["::"] });
    expect(problems(model)).toEqual([]);
    return Object.values(model.symbols).filter(({ kind }) => kind !== "namespace").map(({ signature }) => textOf(signature));
  };

  it("keeps the parameters of one that #undef removes later", () => {
    expect(signatures("#define F_ONE(x, ...) x\n#undef F_ONE\n#define F_TWO(x) x\n#define F_THREE (x)\n#undef F_THREE")).toEqual([
      "#define F_ONE(x, ...)", "#define F_TWO(x)", "#define F_THREE",
    ]);
  });

  it("shows one with arguments that #undef removes later", () => {
    expect(signatures("#define F_SINCE(x)\nF_SINCE(3) int a();\n#undef F_SINCE")[1]).toBe("F_SINCE(3) int a()");
  });

  it("does not hide one whose parts are empty only further on, or before", () => {
    expect(signatures(`#define F_PART constexpr
#define F_API F_PART
F_API int a = 1;
#undef F_PART
#define F_PART
F_API int b = 1;`).filter((text) => !text.startsWith("#"))).toEqual(["F_API int a = 1", "int b = 1"]);
  });
});

it("accepts $ in the names of macros", () => {
  const model = modelOf("#define $API\nnamespace f { $API int a; }");
  expect(problems(model)).toEqual([]);
});

it("shows attributes after the name of a namespace", () => {
  const model = modelOf("#define F_OLD __attribute__((deprecated))\nnamespace f __attribute__((deprecated)) { namespace g F_OLD { int x; } }");
  expect(problems(model)).toEqual([]);
  expect(Object.values(model.symbols).filter(({ kind }) => kind === "namespace").map(({ signature, attributes }) => [textOf(signature), attributes])).toEqual([
    ["namespace f __attribute__((deprecated))", ["__attribute__((deprecated))"]], ["namespace g F_OLD", ["F_OLD"]],
  ]);
});

describe("the arguments of a macro", () => {
  const signatures = (code: string): string[] => {
    const model = modelOf(code);
    expect(problems(model).filter((problem) => !problem.startsWith("clang-error"))).toEqual([]);
    return Object.values(model.symbols).filter(({ kind }) => kind !== "macro").map(({ signature }) => textOf(signature));
  };

  it("are shown, also those that stand for nothing elsewhere", () => {
    const code = "#define API\n#define DECLARE(a, n) a void n()\n#define F_TYPE(x) x\nnamespace f { DECLARE(API, go); F_TYPE(API int) API a; }";
    expect(signatures(code)).toEqual(["namespace f", "DECLARE(API, go)", "F_TYPE(API int) a"]);
  });

  it("can have a bracket that only the macro closes, or nothing does", () => {
    expect(signatures("#define F_CHOOSE(a, b) b\n#define F_OPEN namespace f {\nF_CHOOSE(namespace std {, F_OPEN)\nstruct A {};\n}")).toEqual(["F_CHOOSE(namespace std {, F_OPEN)", "struct A"]);
  });
});

it("a comment before the ; or , after a macro that declares something is about that", () => {
  const model = modelOf(`#define FIELD(t, n) t n
#define X(n) n
namespace f {
struct A { FIELD(int, x) /**< The size. */; };
enum E { X(Red) /**< Red. */, X(Blue) /**< Blue. */ };
}`);
  expect(problems(model)).toEqual([]);
  expect(Object.values(model.symbols).flatMap(({ name, docs }) => (docs ? [[name, docs.brief]] : []))).toEqual([
    ["x", [{ type: "text", text: "The size." }]], ["Red", [{ type: "text", text: "Red." }]], ["Blue", [{ type: "text", text: "Blue." }]],
  ]);
});

it("accepts a comment and a new line inside a pragma", () => {
  expect(problems(modelOf('namespace f { _Pragma /* why */ ("once") int a; _Pragma \\\n("once") int b; }'))).toEqual([]);
});
