import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, expect, it } from "vitest";
import type { VardeOptions } from "../core/options.ts";
import type { LintReport } from "./lint.ts";

const MAIN = fileURLToPath(new URL("main.ts", import.meta.url));

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "varde-lint-"));
  mkdirSync(join(root, "include"));
  mkdirSync(join(root, "site"));
  writeFileSync(join(root, "include/good.hpp"), "#pragma once\nnamespace shop {\n/// Sells to a Customer, see @ref Customer.\nvoid sell();\n}\n");
  writeFileSync(join(root, "include/bad.hpp"), "#pragma once\nnamespace shop {\n/// Buys.\n/// @parm x\nstruct Customer {};\n}\n");
  configure();
});
afterEach(() => rmSync(root, { recursive: true }));

function configure(changes: Partial<VardeOptions> = {}): void {
  const options: VardeOptions = { headers: ["../include/*.hpp"], namespaces: ["shop"], ...changes };
  writeFileSync(join(root, "site/varde.config.mjs"), `export default ${JSON.stringify(options)};`);
}

function run(args: string[], { ci = "", command = "lint", config = ["--config", "site/varde.config.mjs"] } = {}) {
  const env = { ...process.env, NODE_NO_WARNINGS: "1", CI: ci };
  const { status, stdout, stderr } = spawnSync("node", [MAIN, command, ...config, ...args], { cwd: root, encoding: "utf8", env });
  return { status, stdout, stderr };
}
const json = (args: string[] = []): LintReport => JSON.parse(run(["--json", ...args]).stdout) as LintReport;

it("prints what is wrong, and where", () => {
  expect(run([])).toEqual({
    status: 0, stderr: "",
    stdout: "include/bad.hpp:4:5  warning  unknown-command\n    Unknown command @parm\n    Fix: Write @param\n\n1 warning found.\n",
  });
});

it("prints the same as JSON", () => {
  expect(json()).toEqual({
    version: 1, strict: false, failed: false, elsewhere: 0, errorsElsewhere: 0, unknownFiles: [],
    problems: [{
      rule: "unknown-command", severity: "warning", message: "Unknown command @parm", suggestion: "Write @param",
      file: "include/bad.hpp", line: 4, column: 5,
    }],
  });
});

it("fails on warnings by the option `strict`, and always on errors", () => {
  expect([run([]).status, run([], { ci: "true" }).status, run([], { ci: "false" }).status]).toEqual([0, 1, 0]);
  configure({ strict: "always" });
  expect(run([]).status).toBe(1);
  configure({ strict: "never", headers: ["../include/*.hpp", "none.hpp"] });
  expect(run([], { ci: "1" })).toMatchObject({ status: 1, stdout: expect.stringContaining("No files match none.hpp") as string });
});

it("can report on some files only, and still reads the others for links", () => {
  symlinkSync(join(root, "include"), join(root, "link"));
  expect(json(["include/good.hpp"])).toMatchObject({ problems: [], elsewhere: 1, unknownFiles: [] });
  expect(json(["link/bad.hpp"])).toMatchObject({ problems: [{ line: 4 }], elsewhere: 0, unknownFiles: [] });
  expect(run(["site/other.hpp"])).toEqual({
    status: 2, stdout: "No problems found in these files.\nNot shown: 1 problem in other files or in the options.\n",
    stderr: "site/other.hpp is not among the `headers` and `docs` of the config\n",
  });
});

it("explains wrong use and a wrong setup, and prints nothing else", () => {
  expect(run([], { config: [] })).toMatchObject({ status: 1, stdout: "", stderr: expect.stringContaining("does not exist") as string });
  expect(run(["--json"], { command: "dump" })).toMatchObject({ status: 2, stdout: "", stderr: expect.stringContaining("--json is only for lint") as string });
  expect(run(["a.hpp"], { command: "dump" })).toMatchObject({ status: 2, stdout: "", stderr: expect.stringContaining("Unknown command: dump a.hpp") as string });
});
