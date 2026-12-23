/** `@relates`: functions that belong to a class without being its members. */
import { expect, it } from "vitest";
import { operatorsAndFriends } from "../../src/astro/outline.ts";
import { modelOf, problems } from "../support/build.ts";

const model = modelOf(`namespace f {
/// A box.
template <class T> struct Box {
  /// The size.
  /// @relates Box
  void grow();
};
/// A lid.
struct Lid {};
/// Not a class.
void other();
/// Adds two.
/// @relates Box
template <class T> void add(T a);
/// Of both.
/// @relatesalso Box
/// @relatedalso f::Lid
void close();
/// @related Lid
/// @related Lid
void open();
namespace detail {
/// @related Lid
void hidden();
}
/// Of nothing.
/// @relates Nothing
void lost();
/// Of a function.
/// @relates other
void wrong();
/// No function.
/// @relates Box
struct Hinge {};
}`);
const listed = (id: string): string[] => operatorsAndFriends(model, id).map(({ name }) => name);
const idOf = (name: string): string => Object.values(model.symbols).find(({ qualifiedName }) => qualifiedName === name)?.id ?? "";

it("lists functions with the classes that they name", () => {
  expect(listed(idOf("f::Box"))).toEqual(["add", "close"]);
  expect(listed(idOf("f::Lid"))).toEqual(["close", "open"]);
  // They keep their own pages.
  expect(model.placements[idOf("f::add")]?.page).toBe("f/add");
});

it("reports what can't be listed", () => {
  expect(problems(model).filter((text) => !text.startsWith("param-missing"))).toEqual([
    "unresolved-link a.hpp:27 There is no class Nothing that this can belong to",
    "unresolved-link a.hpp:30 There is no class other that this can belong to",
    "malformed-command a.hpp:33 @relates does nothing here, because f::Hinge is no function outside of classes",
  ]);
});
