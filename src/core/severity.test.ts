import { expect, it } from "vitest";
import { isCI, isFailure, isStrict } from "./severity.ts";

it("is strict always, never, or in CI only", () => {
  const table = (["always", "ci", "never"] as const).map((strict) => [isStrict({ strict }, false), isStrict({ strict }, true)]);
  expect(table).toEqual([[true, true], [false, true], [false, false]]);
});

it("knows what CI is", () => {
  expect([undefined, "", "0", "false", "False", "FALSE"].map((CI) => isCI({ CI }))).toEqual(Array(6).fill(false));
  expect(["true", "True", "1", "yes"].map((CI) => isCI({ CI }))).toEqual(Array(4).fill(true));
});

it("fails on errors, and on warnings when strict", () => {
  const failures = (["error", "warning"] as const).map((severity) => [false, true].map((strict) => isFailure({ rule: "unit-suspect", severity }, strict)));
  expect(failures).toEqual([[true, true], [false, true]]);
});

it("never fails on a using declaration, but does on an unknown kind of declaration", () => {
  expect(isFailure({ rule: "unhandled-declaration", severity: "warning" }, true)).toBe(false);
  expect(isFailure({ rule: "unhandled-declaration", severity: "error" }, false)).toBe(true);
});

it("never fails on what is about the site and not about a header", () => {
  for (const rule of ["low-contrast", "missing-source"] as const) expect(isFailure({ rule, severity: "warning" }, true)).toBe(false);
});
