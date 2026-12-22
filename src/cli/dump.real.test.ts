import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, expect, it } from "vitest";
import type { Model } from "../core/model.ts";
import type { VardeOptions } from "../core/options.ts";
import { explain } from "./explain.ts";

const MAIN = fileURLToPath(new URL("main.ts", import.meta.url));

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "varde-dump-"));
  writeFileSync(join(root, "shop.hpp"), "namespace shop {\n/// Sells.\nvoid sell();\n}\n");
});
afterEach(() => rmSync(root, { recursive: true }));

function configure(changes: Partial<VardeOptions> = {}): void {
  const options: VardeOptions = { headers: ["*.hpp"], namespaces: ["shop"], ...changes };
  writeFileSync(join(root, "varde.config.mjs"), `export default ${JSON.stringify(options)};`);
}

const run = (...args: string[]): { status: number | null; stdout: string; stderr: string } =>
  spawnSync("node", [MAIN, "dump", ...args], { cwd: root, encoding: "utf8", env: { ...process.env, NODE_NO_WARNINGS: "1" } });

it("prints the model as JSON, the same each time", () => {
  configure();
  const { status, stdout, stderr } = run();
  expect([status, stderr]).toEqual([0, ""]);
  expect(Object.keys((JSON.parse(stdout) as Model).pages)).toEqual(["shop", "shop/sell"]);
  expect(run("--config", "varde.config.mjs").stdout).toBe(stdout);
});

it("explains a missing config and a wrong setup, and prints nothing else", () => {
  expect(run()).toMatchObject({ status: 1, stdout: "", stderr: expect.stringContaining("varde.config.mjs does not exist") as string });
  configure({ libclang: "/none" });
  expect(run()).toMatchObject({ status: 1, stdout: "", stderr: expect.stringContaining("Run varde doctor") as string });
});

it("does not hide mistakes in varde", () => {
  expect(explain(new TypeError("x is undefined"))).toBeNull();
});
