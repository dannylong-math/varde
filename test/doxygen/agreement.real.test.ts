import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { toComparable } from "./comparable.ts";
import { compare } from "./compare.ts";
import { convert } from "./convert.ts";
import { smallModel } from "./hand-written.ts";
import { runDoxygen } from "./run.ts";

it("agrees with a model written by hand", () => {
  const root = fileURLToPath(new URL("fixtures", import.meta.url));
  const reference = convert(runDoxygen({ root, headers: ["small.hpp"] }).xml);
  expect(compare(toComparable(smallModel()), reference)).toEqual([
    // Doxygen's fault: without a blank line after `@{`, the first comment becomes part of the block (section 4.4).
    { subject: "lib::Box<int>::get(int, const char*) const &", aspect: "docs", varde: "documented", doxygen: null },
    { subject: "@name Access in lib::Box<int>", aspect: "docs", varde: null, doxygen: "documented" },
  ]);
});
