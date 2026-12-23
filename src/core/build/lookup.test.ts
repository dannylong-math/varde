import { expect, it } from "vitest";
import { parseQuery } from "./lookup.ts";

it.each([
  ["f", "f", null, ""], ["::a::f", "a|f", null, ""], ["f()", "f", "", ""], ["a :: f ( int , const T & ) const &&", "a|f", "int|const T&", "const|&&"],
  ["Box<int, A<b::c>>::get(std::array<int, 3>)", "Box<int,A<b::c>>|get", "std::array<int,3>", ""],
  ["f(const int, int* const)", "f", "int|int*", ""],
  ["operator()(int)", "operator()", "int", ""], ["a::operator<(A, B)", "a|operator<", "A|B", ""], ["operator<<=", "operator<<=", null, ""],
  ["operator bool() const", "operator bool", "", "const"], ["A::operator const char*", "A|operator const char*", null, ""],
  ['operator"" _km', 'operator""_km', null, ""], ["A::~A()", "A|~A", "", ""],
])("reads %s", (text, parts, params, qualifiers) => {
  const query = parseQuery(text);
  expect(query?.isGlobal).toBe(text.startsWith("::"));
  expect(query?.parts.map(({ name, args }) => name + args).join("|")).toBe(parts);
  expect(query?.params?.join("|") ?? null).toBe(params);
  expect(query?.qualifiers.join("|")).toBe(qualifiers);
});

it.each(["", "x.size() == 3", "f(i) + 1", "a b", "a::", "1 + 2", "-x", "f(", "x[3]"])("does not take %j for a name", (text) => {
  expect(parseQuery(text)).toBeNull();
});
