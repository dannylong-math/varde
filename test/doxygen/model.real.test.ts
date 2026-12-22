/** Compares our models with Doxygen's: SPEC.md section 11.3. Everything is visible, because hiding is our own rule. */
import { readdirSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { readProgram } from "../../src/clang/read.ts";
import { buildModel } from "../../src/core/build/build.ts";
import { parseOptions, type ResolvedOptions } from "../../src/core/options.ts";
import { fugacityOptions, tagFugacity } from "../support/fugacity.ts";
import { fugacity } from "../support/tools.ts";
import { accepted, acceptedWhenTagged } from "./accepted-fugacity.ts";
import { acceptedIn, causes } from "./accepted-fixtures.ts";
import { type AcceptedDifference, assertAgreement } from "./compare.ts";
import { toComparable } from "./comparable.ts";
import { convert } from "./convert.ts";
import { runDoxygen } from "./run.ts";

const FIXTURES = fileURLToPath(new URL("../fixtures/", import.meta.url));
const EVERYTHING = { namespaces: ["::"], include: { internalNamespaces: [] } };

function checkAgreement(options: ResolvedOptions, root: string, list: AcceptedDifference[]): void {
  const program = readProgram(options, root);
  const { includes, defines } = options.compile;
  const paths = program.files.map(({ path }) => path);
  const { xml } = runDoxygen({ root, headers: paths, includes, defines });
  assertAgreement(toComparable(buildModel(program, options)), convert(xml), list);
}

describe("fixtures", () => {
  it.each(readdirSync(FIXTURES))("agrees with Doxygen on %s", (name) => {
    const options = parseOptions({ ...EVERYTHING, headers: ["*.hpp"], compile: { includes: ["."] } });
    checkAgreement(options, `${FIXTURES}${name}`, acceptedIn(name));
  });

  it("has no accepted differences for fixtures that don't exist", () => {
    const names = new Set(readdirSync(FIXTURES));
    expect(causes.flatMap(({ fixtures }) => Object.keys(fixtures)).filter((name) => !names.has(name))).toEqual([]);
  });
});

describe("Fugacity", () => {
  it("agrees with Doxygen", () => {
    checkAgreement(fugacityOptions(EVERYTHING), fugacity(), accepted);
  });

  it("agrees with Doxygen when its families are marked", () => {
    const root = tagFugacity(readProgram(fugacityOptions(), fugacity()));
    try {
      checkAgreement(fugacityOptions(EVERYTHING), root, acceptedWhenTagged);
    } finally {
      rmSync(root, { recursive: true });
    }
  });
});
