/** Facts that the shown declaration doesn't have itself. */
import { describe, expect, it } from "vitest";
import { textOf } from "../../src/core/build/entities.ts";
import type { Model, Symbol } from "../../src/core/model.ts";
import { modelOf, problems } from "../support/build.ts";

const called = (model: Model, name: string): Symbol[] => Object.values(model.symbols).filter((symbol) => symbol.name === name);

describe("a default value that only another declaration has is in the signature", () => {
  it.each([
    ["template <class T, class U = int> struct A;", "template <class T, class U> struct A {};", "template <class T, class U = int> struct A"],
    ["template <class = int, int = 3> struct A;", "template <class T, /* b */ int N> struct A final {};", "template <class T = int, int N = 3> struct A final"],
    ["template <class = int, int = 3> struct A;", "template <class, int> struct A {};", "template <class = int, int = 3> struct A"],
    ["template <class T, class V = T*> struct A;", "template <class U, class W> struct A {};", "template <class U, class W = U*> struct A"],
    ["struct B {}; template <template <class> class T, class U = B> struct A;", "template <template <class> class T, class U> struct A {};", "template <template <class> class T, class U = B> struct A"],
    ["template <class T, class U = int> struct A;", "template <class T, class U> struct EXPORT A {};", "template <class T, class U = int> struct A"],
    ["template <class T = int> int A(T a, int b = 3);", "template <class T> int A(T a, int b) { return b; }", "template <class T = int> int A(T a, int b = 3)"],
  ])("%s", (forward, definition, signature) => {
    const model = modelOf(`#define EXPORT\nnamespace f {\n${forward}\n/// About it.\n${definition}\n}`);
    expect(problems(model).filter((line) => !line.startsWith("param-missing"))).toEqual([]);
    const [symbol] = called(model, "A") as [Symbol];
    expect(textOf(symbol.signature)).toBe(signature);
    // Links in it work as anywhere else.
    if (signature.endsWith("U = B> struct A")) expect(symbol.signature).toContainEqual({ kind: "symbol", text: "B", target: (called(model, "B")[0] as Symbol).id });
  });

  it("also when it names a parameter of the class around it", () => {
    const model = modelOf("namespace f {\ntemplate <class T> struct B { template <class U = T*> struct A; };\n/// About it.\ntemplate <class T> template <class U> struct B<T>::A {};\n}");
    expect(textOf((called(model, "A")[0] as Symbol).signature)).toBe("template <class T> template <class U = T*> struct B<T>::A");
  });

  it("but not when it names something that this one calls otherwise", () => {
    const signature = (code: string, name: string): string[] =>
      Object.values(modelOf(`namespace f { ${code} }`).symbols).filter((symbol) => symbol.name === name).map((symbol) => textOf(symbol.signature));
    expect(signature("template <class T> struct B { template <class U = T*> struct A; }; template <class X> template <class U> struct B<X>::A {};", "A")).toEqual(["template <class X> template <class U> struct B<X>::A"]);
    expect(signature("template <class T> struct B { template <class U = T*> struct A; }; template <class T> template <class U> struct B<T>::A {};", "A")).toEqual(["template <class T> template <class U = T*> struct B<T>::A"]);
    expect(signature("template <class T> struct B { void go(int); }; template <class T> void B<T>::go(int a = sizeof(T)) {}", "go")).toEqual(["void go(int = sizeof(T))"]);
    expect(signature("template <class T> struct B { void go(int); }; template <class X> void B<X>::go(int a = sizeof(X)) {}", "go")).toEqual(["void go(int)"]);
  });

  it("but not where a macro makes the parameters", () => {
    const model = modelOf("#define ARGS (int a, int b)\nnamespace f {\nvoid go(int a, int b = 3);\n/// About it.\nvoid go ARGS;\n}");
    expect(textOf((called(model, "go")[0] as Symbol).signature)).toBe("void go ARGS");
  });
});

it("tells the value of an enumerator that has none in its signature", () => {
  const model = modelOf(`namespace f {
enum Material { copper, insulating = 4, silica, glass = -7, foam };
enum class Big : unsigned long long { top = 18446744073709551614ull, last };
template <int N> struct A { enum { a = N, b }; };
}`);
  const values = Object.fromEntries(Object.values(model.symbols).filter(({ kind }) => kind === "enumerator").map(({ name, value }) => [name, value]));
  // What a template gives them depends on its arguments.
  expect(values).toEqual({ copper: "0", silica: "5", foam: "-6", last: "18446744073709551615" });
});

it("reports addresses that browsers would run, once and where they are", () => {
  const model = modelOf(`/** @file\n * [d](data:text/html,x) */\nnamespace f {
/**
 * Short.
 *
 * [a](javascript:alert(1)), ![b](vbscript:x), [c](https://a.b), [e](#here), [f](/x), [g](mailto:a@b.c)
 */
void go();
/// @internal [h](javascript:x)
void hidden();
}`);
  expect(problems(model)).toEqual([
    'unresolved-link a.hpp:2 The address "data:text/html,x" is not shown as a link: only http, https and mailto are allowed',
    'unresolved-link a.hpp:7 The address "javascript:alert(1)" is not shown as a link: only http, https and mailto are allowed',
    'unresolved-link a.hpp:7 The address "vbscript:x" is not shown as a link: only http, https and mailto are allowed',
  ]);
});

it("keeps the unit of a second description of the result", () => {
  const model = modelOf("namespace f {\n/// Goes.\n/// @return First [Pa]\nint go();\n/// @return Second [K]\nint go();\n}");
  expect(JSON.stringify(called(model, "go")[0]?.docs?.returns)).toContain("[K]");
  expect(problems(model)).toEqual([]);
});
