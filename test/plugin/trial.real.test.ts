import { mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fugacity } from "../support/tools.ts";
import { check, codeTokens, otherChanges, prepare, stripDocs } from "./trial.ts";

describe("stripDocs", () => {
  it.each([
    ["/// A.\n/// B.\nint a;\n", "int a;\n"],
    ["int a; ///< A.\nint b;\n", "int a;\nint b;\n"],
    ["int a, /**< A. */ b;\n", "int a,  b;\n"],
    ["// Kept.\n  /** A.\n   */\n  int a;", "// Kept.\n  int a;"],
    ["int a;\n/// At the end.", "int a;\n"],
    ['auto a = "/// text";\n', 'auto a = "/// text";\n'],
  ])("takes the comments out of %j", (text, expected) => {
    expect(stripDocs(text)).toBe(expected);
  });
});

describe("otherChanges", () => {
  const before = "#define A 1\nint a = A; // Kept.\n";

  it("allows documentation comments", () => {
    expect(otherChanges(before, "/// One.\n#define A 1\n\n/** Two. */\nint a = A; // Kept.\n")).toEqual([]);
  });

  it.each([
    ["#define A 1\nint a = B; // Kept.\n", "The code changed at token 8: identifier B instead of identifier A"],
    ["#define A 1\nint a = A;; // Kept.\n", "The code changed at token 10: punctuation ; instead of end"],
    ["#define A 1\nint a = A // Kept.\n", "The code changed at token 9: end instead of punctuation ;"],
    ["#define A 1 int a = A; // Kept.\n", "The code changed at token 4: keyword int instead of end of directive"],
    ["#define A 1\nint a = A; // Lost.\n", "Ordinary comments changed"],
  ])("finds the change in %j", (after, change) => {
    expect(otherChanges(before, after)).toEqual([change]);
  });
});

describe("a trial", () => {
  const HEADER = "include/fugacity/residual_models/van_der_waals.hpp";
  let folder: string;
  let path: string;
  beforeAll(() => {
    folder = join(mkdtempSync(join(tmpdir(), "varde-trial-")), "project");
    path = join(folder, HEADER);
    prepare(folder);
  });
  afterAll(() => rmSync(join(folder, ".."), { recursive: true }));

  it("starts without documentation, but with all code", () => {
    const original = readFileSync(join(fugacity(), HEADER), "utf8");
    const stripped = readFileSync(path, "utf8");
    expect(stripped).not.toMatch(/\/\/[/!]|\/\*[*!]/);
    expect(codeTokens(stripped)).toEqual(codeTokens(original));
  });

  it("does not pass when nothing is done, and passes with the comments of Fugacity itself", async () => {
    expect((await check(HEADER, folder)).some((mistake) => mistake.includes("VanDerWaals has no documentation"))).toBe(true);
    writeFileSync(path, readFileSync(join(fugacity(), HEADER), "utf8"));
    expect(await check(HEADER, folder)).toEqual([]);
  });

  it("does not pass when the settings changed so that the header is not checked", async () => {
    const config = join(folder, "varde.config.mjs");
    const text = readFileSync(config, "utf8");
    writeFileSync(config, text.replace("include/**/*.hpp", "include/fugacity/core/*.hpp"));
    expect(await check(HEADER, folder)).toEqual(["varde.config.mjs changed"]);
    rmSync(config);
    expect(await check(HEADER, folder)).toEqual(["varde.config.mjs is gone"]);
    writeFileSync(config, text);
  });

  it("does not pass when a header is gone, or came in addition", async () => {
    renameSync(path, `${path}.hpp`);
    expect(await check(HEADER, folder)).toEqual([`${HEADER} is gone`, `${HEADER}.hpp is new`]);
    renameSync(`${path}.hpp`, path);
    expect(await check(HEADER, folder)).toEqual([]);
  });

  it("does not pass when another header changed", async () => {
    writeFileSync(join(folder, "include/fugacity/core/numbers.hpp"), "");
    expect(await check(HEADER, folder)).toContain(`include/fugacity/core/numbers.hpp changed, but only ${HEADER} should`);
  });
});
