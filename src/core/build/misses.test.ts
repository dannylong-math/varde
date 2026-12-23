import { expect, it } from "vitest";
import { describeMiss, listNames } from "./misses.ts";

it("lists only as many names as help to choose one", () => {
  const names = ["a", "b", "c", "d", "e", "f", "g", "h"];
  expect(describeMiss("x", { kind: "ambiguous", names })).toBe("x means several things: a, b, c, d, e, f and 2 more");
  expect(describeMiss("x", { kind: "ambiguous", names: names.slice(0, 2) })).toBe("x means several things: a, b");
  expect([names, names.slice(0, 3), ["a"], []].map((list) => listNames(list, 3))).toEqual(["a, b, c and 5 more", "a, b and c", "a", ""]);
});
