import { expect, it } from "vitest";
import type { Problem, RuleName } from "./model.ts";
import { formatProblem } from "./format.ts";

const problem = (rule: RuleName): Problem =>
  ({ rule, severity: "warning", message: "Something is wrong", suggestion: null, file: "a.hpp", line: 3, column: 1 });

it("writes a problem with its place and the way to correct it", () => {
  expect(formatProblem(problem("math-invalid"))).toBe("a.hpp:3: Something is wrong (math-invalid)");
  expect(formatProblem({ ...problem("invariant"), line: 0, suggestion: "Report it" })).toBe("a.hpp: Something is wrong (invariant)\n    Report it");
  expect(formatProblem({ ...problem("low-contrast"), file: null })).toBe("Something is wrong (low-contrast)");
});
