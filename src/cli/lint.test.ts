import { expect, it } from "vitest";
import type { Problem } from "../core/model.ts";
import { formatReport, report } from "./lint.ts";

const problem = (changes: Partial<Problem>): Problem => ({
  rule: "unit-suspect", severity: "warning", message: "Odd", suggestion: "Do this", file: "../include/a.hpp", line: 3, column: 5, ...changes,
});
const docs = { path: "", include: null, docs: null };
const model = {
  files: { "../include/a.hpp": docs, "../include/b.hpp": docs },
  problems: [
    problem({ rule: "clang-error", severity: "error", message: "No files match x", file: null, line: 0, column: 0 }),
    problem({}),
    problem({ rule: "invariant", severity: "error", message: "Two\nlines", suggestion: null, file: "../include/b.hpp", line: 0, column: 0 }),
    problem({ rule: "clang-error", file: "/usr/include/c.h" }),
  ],
};
const lint = (files: string[], strict = false) => report(model, { cwd: "/project", root: "/project/site", files, strict });

it("gives paths from the current folder, except for files that are not the user's", () => {
  expect(lint([])).toMatchObject({ failed: true, elsewhere: 0, unknownFiles: [] });
  expect(lint([]).problems.map(({ file }) => file)).toEqual([null, "include/a.hpp", "include/b.hpp", "/usr/include/c.h"]);
});

it("counts what is in other files than those asked for, and names files that it doesn't know", () => {
  expect(lint(["include/a.hpp", "include/../other.hpp"])).toMatchObject({
    failed: false, problems: [{ file: "include/a.hpp", line: 3, column: 5 }], elsewhere: 3, errorsElsewhere: 2, unknownFiles: ["include/../other.hpp"],
  });
  expect(lint(["/project/include/a.hpp"], true)).toMatchObject({ failed: true, strict: true, unknownFiles: [] });
});

it("writes a report for people", () => {
  expect(formatReport(lint([]))).toBe(`options  error  clang-error
    No files match x
    Fix: Do this

include/a.hpp:3:5  warning  unit-suspect
    Odd
    Fix: Do this

include/b.hpp  error  invariant
    Two
    lines

/usr/include/c.h:3:5  warning  clang-error
    Odd
    Fix: Do this

2 errors and 2 warnings found.`);
  expect(formatReport(lint(["include/a.hpp"], true)).split("\n").slice(-3)).toEqual([
    "1 warning found.", "Warnings count as errors here, because of the option `strict`.", "Not shown: 3 problems in other files or in the options. 2 of them are errors, which can make this result wrong.",
  ]);
  expect(formatReport({ ...lint([]), problems: [], failed: false })).toBe("No problems found.");
  expect(formatReport({ ...lint([]), problems: [], failed: false, elsewhere: 2, errorsElsewhere: 1 }))
    .toBe("No problems found in these files.\nNot shown: 2 problems in other files or in the options. 1 of them is an error, which can make this result wrong.");
});
