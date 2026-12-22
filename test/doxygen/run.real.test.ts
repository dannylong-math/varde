import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { convert } from "./convert.ts";
import { runDoxygen } from "./run.ts";

let root = "";
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "varde test "));
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true });
});

it("uses the defines, include paths and example folders", () => {
  writeFileSync(join(root, "config.h"), "#define FROM_INCLUDE\n");
  writeFileSync(join(root, "example.cpp"), "//! [part]\nrun();\n//! [part]\n");
  writeFileSync(join(root, "a.hpp"), [
    '#include "config.h"',
    "#if defined(FROM_INCLUDE) && defined(DEFINED) && VALUE == 2",
    "/// Text.",
    "///",
    "/// @snippet example.cpp part",
    "void visible();",
    "#endif",
  ].join("\n"));
  const run = (options: object): unknown =>
    convert(runDoxygen({ root, headers: ["a.hpp"], ...options }).xml).symbols
      .map(({ name, docs, location }) => [name, docs?.body.code, location.file]);
  expect(run({ includes: ["."], examples: ["."], defines: ["DEFINED", "VALUE=2"] }))
    .toEqual([["visible", [{ lang: "cpp", text: "run();" }], "a.hpp"]]);
  expect(run({ includes: ["."], examples: ["."] })).toEqual([]);
});

it("rejects files that do not exist, which Doxygen itself would skip", () => {
  expect(() => runDoxygen({ root, headers: ["missing.hpp"] })).toThrow(/missing\.hpp does not exist/);
});

it("rejects another version of Doxygen", () => {
  const program = join(root, "doxygen");
  writeFileSync(program, "#!/bin/sh\necho '1.9.8 (abc)'\n");
  chmodSync(program, 0o755);
  vi.stubEnv("VARDE_DOXYGEN", program);
  expect(() => runDoxygen({ root, headers: [] })).toThrow(/is Doxygen 1\.9\.8 \(abc\), but the comparison needs exactly 1\.18\.0/);
});

it("says which program is missing", () => {
  vi.stubEnv("VARDE_DOXYGEN", join(root, "nowhere"));
  expect(() => runDoxygen({ root, headers: [] })).toThrow(/nowhere does not exist/);
});
