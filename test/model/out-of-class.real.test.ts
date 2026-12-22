/** Classes that are declared in a class template, and defined after it. libclang says that they start at the last template header. */
import { expect, it } from "vitest";
import { textOf } from "../../src/core/build/entities.ts";
import { modelOf, problems } from "../support/build.ts";

it.each([
  ["template <class T> template <class U> struct A<T>::C { int y; };", "C"],
  ["template <class T>\ntemplate <class U>\nstruct A<T>::C { int y; };", "C"],
  ["template <class T> requires (sizeof(T) > 1) template <class U> struct R<T>::C { int y; };", "C"],
  ["template <class T> template <class U> struct A<T>::C<U*> { int y; };", "C"],
  ["template <class T> struct A<T>::B { int y; };", "B"],
  ["struct P::Q { int y; };", "Q"],
  ["template <> struct A<int>::B { int y; };", "B"],
])("reads all of %j", (code, name) => {
  const model = modelOf(`namespace f {
template <class T> struct A { struct B; template <class U> struct C; };
template <class T> requires (sizeof(T) > 1) struct R { template <class U> struct C; };
struct P { struct Q; };
/// About it.
${code}
}`);
  expect(problems(model)).toEqual([]);
  const documented = Object.values(model.symbols).filter(({ docs }) => docs);
  expect(documented.map((symbol) => [symbol.name, textOf(symbol.signature).trim()])).toEqual([[name, code.replace(/ \{.*/s, "").replaceAll("\n", " ")]]);
  // The outer template header belongs to the class around it.
  expect(documented[0]?.templateParams.map((param) => param.name)).toEqual(code.includes("U") ? ["U"] : []);
});
