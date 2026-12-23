/** Places that HTML names in comments, which may be the same in several of them. */
import { expect, it } from "vitest";
import { modelOf, problems } from "../support/build.ts";

const HEADER = `namespace f {
/// A box.
struct Box {
  /// One.
  /// <h3 id="example">Example</h3>
  void one();
  /// Two.
  /// <h3 id="example">Example</h3>
  /// @anchor twice @anchor twice
  void two();
};
/// Far. See @ref example.
/// <h3 id="example">Example</h3>
void far();
}`;

it("keeps the first of several on a page, and reports the others", () => {
  const model = modelOf(HEADER);
  const anchors = (name: string): string[] => {
    const docs = Object.values(model.symbols).find(({ qualifiedName }) => qualifiedName === name)?.docs;
    return Array.from(JSON.stringify(docs).matchAll(/"type":"anchor","id":"(\w+)"/g), ([, id]) => id as string);
  };
  expect([anchors("f::Box::one"), anchors("f::Box::two"), anchors("f::far")]).toEqual([["example"], ["twice"], ["example"]]);
  expect(problems(model)).toEqual([
    "malformed-command a.hpp:8 The name example is already that of another place on the same page, so this one has none",
    "malformed-command a.hpp:9 The name twice is already that of another place on the same page, so this one has none",
    "unresolved-link a.hpp:12 example means several things",
  ]);
});

it("does so on the first page too", () => {
  const model = modelOf({ "a.hpp": '/// @file\n/// A. <a name="x"></a>\n\n/// N.\nnamespace f {}', "b.hpp": '/// @file\n/// B x. <a name="x"></a>\n\n/// N.\nnamespace f {}' });
  expect(problems(model)).toEqual(["malformed-command b.hpp:2 The name x is already that of another place on the same page, so this one has none"]);
  // Not at the word in the text before it.
  expect(model.problems.map(({ column }) => column)).toEqual([19]);
});
