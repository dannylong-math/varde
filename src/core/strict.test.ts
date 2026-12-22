import { expect, it } from "vitest";
import type { Problem, RuleName } from "./model.ts";
import { formatProblem, stopsBuild } from "./strict.ts";

const problem = (rule: RuleName, severity: Problem["severity"] = "warning"): Problem =>
  ({ rule, severity, message: "Something is wrong", suggestion: null, file: "a.hpp", line: 3, column: 1 });

it("stops only builds in CI by default", () => {
  expect(stopsBuild(problem("unresolved-link"), "ci", true)).toBe(true);
  expect(stopsBuild(problem("unresolved-link"), "ci", false)).toBe(false);
  expect(stopsBuild(problem("unresolved-link"), "always", false)).toBe(true);
  expect(stopsBuild(problem("clang-error", "error"), "ci", true)).toBe(true);
  expect(stopsBuild(problem("clang-error", "error"), "never", true)).toBe(false);
});

it("never stops a build because of advice", () => {
  const advice: RuleName[] = [
    "unhandled-declaration", "param-missing", "orphan-comment", "undocumented", "skipped-code", "family-first-member",
    "family-conflict", "unit-suspect", "low-contrast", "missing-source", "clang-error",
  ];
  for (const rule of advice) expect(stopsBuild(problem(rule), "always", true), rule).toBe(false);
});

it("always stops for a mistake of varde itself, unless that is turned off", () => {
  expect(stopsBuild(problem("invariant", "error"), "ci", false)).toBe(true);
  expect(stopsBuild(problem("invariant", "error"), "never", true)).toBe(false);
});

it("writes a problem with its place and the way to correct it", () => {
  expect(formatProblem(problem("math-invalid"))).toBe("a.hpp:3: Something is wrong (math-invalid)");
  expect(formatProblem({ ...problem("invariant"), line: 0, suggestion: "Report it" })).toBe("a.hpp: Something is wrong (invariant)\n    Report it");
  expect(formatProblem({ ...problem("low-contrast"), file: null })).toBe("Something is wrong (low-contrast)");
});
