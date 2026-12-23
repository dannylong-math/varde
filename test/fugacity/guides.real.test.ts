// The converted guides of Fugacity: every name leads to the right page, and the example is valid C++.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { compileArguments } from "../../src/clang/compile.ts";
import { openClang } from "../../src/clang/locate.ts";
import { readMentions } from "../../src/core/comments/markdown.ts";
import { Names } from "../../src/core/guides/names.ts";
import { parseOptions } from "../../src/core/options.ts";
import { loadModel } from "../../src/load/load.ts";
import { fugacityOptions } from "../support/fugacity.ts";
import { fugacity } from "../support/tools.ts";
import { convertGuides } from "./guides.ts";

const { pages, examples, links } = convertGuides();

it("have a link to the page of the class for each of the 17 that led to /api/", () => {
  expect(links).toBe(17);
  const options = fugacityOptions();
  const names = new Names(loadModel(options, fugacity()), options.namespaces);
  const found = Object.entries(pages).flatMap(([file, text]) => readMentions(text.replace(/^---\n[^]*?\n---\n/, ""), { isMdx: file.endsWith(".mdx"), math: true }).flatMap((mention) => {
    if (mention.kind !== "link" && mention.kind !== "code") return [];
    const answer = mention.kind === "link" ? names.link(mention.name) : names.guess(mention.name);
    return answer === null ? [] : [`${file} ${mention.name} ${answer.kind === "found" ? answer.place.page : answer.message}`];
  }));
  const all = (file: string, list: string[]) => list.map((name) => `${file} ${name} fugacity/${name.replace("fugacity::", "")}`);
  expect(found.sort()).toEqual([
    ...all("concepts.md", ["EquationOfState", "fugacity::BaseIdealEoS", "fugacity::BaseIdealEoS"]),
    ...Array(2).fill("implementing-a-new-eos.md FUGACITY_ALWAYS_INLINE global") as string[],
    ...all("implementing-a-new-eos.md", [
      "EquationOfState", "IdealEoS", "ResidualEoS", "fugacity::BaseEoS", "fugacity::BaseIdealEoS", "fugacity::EoS", "fugacity::Nasa7", "fugacity::xlnx",
    ]),
    ...all("tutorial.mdx", [
      "fugacity::ConstantCp", "fugacity::EoS", "fugacity::Nasa7", "fugacity::Nasa9", "fugacity::NoResidual", "fugacity::NoResidual", "fugacity::PengRobinson", "fugacity::VanDerWaals",
    ]),
  ].sort());
  expect(Object.values(pages).join("\n")).not.toMatch(/\]\(\/|\.html\)/);
});

it("have an example that Clang accepts", () => {
  // It can't be linked without Enzyme, which makes the derivatives.
  const root = mkdtempSync(join(tmpdir(), "varde-example-"));
  const errors = (text: string) => {
    const file = join(root, "tutorial.cpp");
    writeFileSync(file, text);
    const { compile } = parseOptions({ headers: ["tutorial.cpp"], namespaces: ["fugacity"], compile: { includes: [join(fugacity(), "include")] } });
    // Not with varde's reader, which skips the bodies of functions.
    const { library, resourceDir } = openClang();
    return library.parse({ file, args: compileArguments(compile, root, resourceDir) }, (unit) => (
      unit.diagnostics().filter(({ severity }) => severity === "error" || severity === "fatal").map(({ message }) => message)
    ));
  };
  try {
    const { "tutorial.cpp": program = "" } = examples;
    expect(errors(program)).toEqual([]);
    expect(errors(program.replace("calc_enthalpy", "calc_enthalpies")).join()).toContain("calc_enthalpies");
  } finally {
    rmSync(root, { recursive: true });
  }
});
