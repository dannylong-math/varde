import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { VardeOptions } from "../core/options.ts";
import { doctor } from "./doctor.ts";
import type { DoctorOptions } from "./doctor.ts";
import { checkNode, formatChecks } from "./node-version.ts";
import type { Check } from "./node-version.ts";

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "varde-doctor-"));
  mkdirSync(join(root, "include"));
  writeFileSync(join(root, "include/shop.hpp"), "#include <vector>\nnamespace shop { std::vector<int> prices(); }\n");
});
afterEach(() => rmSync(root, { recursive: true }));

function configure(changes: Partial<VardeOptions> = {}, file = "varde.config.mjs"): void {
  const options: VardeOptions = { headers: ["include/*.hpp"], namespaces: ["shop"], ...changes };
  writeFileSync(join(root, file), `export default ${JSON.stringify(options)};`);
}

/** `name: status` for each check. */
const summary = (checks: Check[]): string[] => checks.map(({ name, status }) => `${name}: ${status}`);

/** The only failed check. */
async function failure(options: Partial<DoctorOptions> = {}): Promise<Check> {
  const failed = (await doctor({ cwd: root, ...options })).filter((check) => check.status === "failed");
  expect(failed).toHaveLength(1);
  return failed[0] as Check;
}

describe("doctor", () => {
  it("approves a working project", async () => {
    configure({ compile: { includes: ["include"] } });
    const checks = await doctor({ cwd: root });
    expect(summary(checks)).toEqual([
      "Node: ok", "libclang: ok", "Clang's headers: ok", "Config: ok", "Compile settings: ok", "Headers: ok", "Options: ok",
    ]);
    expect(formatChecks(checks)).toContain("Everything works.");
  });

  it("still checks libclang when there is no config", async () => {
    const checks = await doctor({ cwd: root });
    expect(summary(checks)).toEqual([
      "Node: ok", "libclang: ok", "Clang's headers: ok", "Config: failed", "Compile settings: skipped",
    ]);
  });

  it("reports a libclang that is not there, from the environment and from the config", async () => {
    configure();
    expect(await failure({ env: { VARDE_LIBCLANG: "/none" } })).toMatchObject({
      name: "libclang",
      detail: "VARDE_LIBCLANG is /none, which does not exist",
    });
    // Another file, because Node loads each module only once.
    configure({ libclang: "clang" }, "other.mjs");
    expect((await failure({ config: "other.mjs" })).detail).toContain(join(root, "clang"));
  });

  it("reports a missing include, and what to add", async () => {
    writeFileSync(join(root, "include/shop.hpp"), "#include <money.hpp>\n");
    configure();
    expect(await failure()).toMatchObject({
      name: "Headers",
      detail: expect.stringMatching(/1 error.*include\/shop\.hpp:1: 'money\.hpp' file not found/),
      fix: "Add the folder that contains money.hpp to `compile.includes`",
    });
  });

  it("reports namespaces that are not there, or have nothing to document, and what there is", async () => {
    configure({ namespaces: ["sjop"] });
    expect(await failure()).toMatchObject({ name: "Options", detail: "There is no namespace sjop in the headers", fix: "Correct `namespaces`: the headers have shop" });
    writeFileSync(join(root, "include/empty.hpp"), "namespace empty {}\n");
    configure({ namespaces: ["shop", "empty"] }, "other.mjs");
    expect(await failure({ config: "other.mjs" })).toMatchObject({ name: "Options", detail: "The namespace empty has nothing to document" });
  });

  it("accepts headers without include guards, as the reader does", async () => {
    writeFileSync(join(root, "include/shop.hpp"), "namespace shop { struct A {}; }\n");
    writeFileSync(join(root, "include/use.hpp"), '#include "shop.hpp"\nnamespace shop { A a(); }\n');
    configure();
    expect((await doctor({ cwd: root })).filter(({ status }) => status !== "ok")).toEqual([]);
  });

  it("reports other C++ errors", async () => {
    writeFileSync(join(root, "include/shop.hpp"), "Unknown a;\nUnknown b;\n");
    configure();
    const { detail, fix } = await failure();
    expect(detail).toContain("2 errors");
    expect(fix).toMatch(/the same standard, includes and defines.*, or correct the code/);
  });

  it.each<[string, Partial<VardeOptions>, string]>([
    ["patterns that match nothing", { headers: ["include/*.hpp", "src/*.h"] }, "No files match src/*.h"],
    ["comment files that are not there", { docs: ["groups.dox"] }, "No files match groups.dox"],
    ["include folders that are not there", { compile: { includes: ["inc"] } }, "/inc"],
    ["an unknown standard", { compile: { std: "c++1999" } }, "-std=c++1999"],
    ["a missing compile_commands.json", { compile: { compileCommands: "none.json" } }, "none.json"],
  ])("reports %s", async (_, changes, detail) => {
    configure(changes);
    const check = await failure();
    expect(check.detail).toContain(detail);
    expect(check.fix).toBeTruthy();
  });
});

it("checkNode compares versions as numbers", () => {
  expect(["22.23.4", "22.100.0", "24.0.0"].map((version) => checkNode(version).status)).toEqual(["ok", "ok", "ok"]);
  expect(["22.23.3", "22.9.9", "8.99.99"].map((version) => checkNode(version).status)).toEqual(
    Array(3).fill("failed"),
  );
});

it("formatChecks shows fixes and counts problems", () => {
  const failed: Check = { name: "B", status: "failed", detail: "two\nlines", fix: "do this" };
  const text = formatChecks([{ name: "A", status: "ok", detail: "fine" }, failed, { name: "C", status: "skipped", detail: "later" }]);
  expect(text).toBe("✓ A: fine\n✗ B: two\n    lines\n    Fix: do this\n- C: later\n\n1 problem found.");
  expect(formatChecks([failed, failed])).toContain("2 problems found.");
});

describe("the command", () => {
  const main = fileURLToPath(new URL("main.ts", import.meta.url));
  const run = (...args: string[]): { status: number | null; stdout: string; stderr: string } =>
    spawnSync(process.execPath, [main, ...args], { cwd: root, encoding: "utf8" });

  it("exits with 0 when all is well and 1 when it is not", () => {
    expect(run("doctor")).toMatchObject({ status: 1, stdout: expect.stringContaining("✗ Config") });
    configure();
    expect(run("doctor")).toMatchObject({ status: 0, stdout: expect.stringContaining("Everything works.") });
    expect(run("doctor", "--config", "none.mjs")).toMatchObject({ status: 1 });
  });

  it("says that Node is too old, before loading code that an old Node cannot load", () => {
    // On Node 20 the import of `globSync` already fails, so nothing but these files may be loaded.
    const cli = join(root, "cli");
    for (const folder of ["cli", "core"]) mkdirSync(join(root, folder));
    for (const name of ["cli/main.ts", "cli/node-version.ts", "cli/banner.ts", "core/severity.ts"]) {
      copyFileSync(new URL(`../${name}`, import.meta.url), join(root, name));
    }
    writeFileSync(
      join(root, "old.mjs"),
      'Object.defineProperty(process, "versions", { value: { ...process.versions, node: "20.20.2" } });',
    );
    const load = process.versions.bun ? "--preload" : "--import";
    const old = (...args: string[]): unknown =>
      spawnSync(process.execPath, [load, join(root, "old.mjs"), join(cli, "main.ts"), ...args], { encoding: "utf8" });
    expect(old("doctor")).toMatchObject({
      status: 1,
      stdout: expect.stringMatching(/✗ Node: 20\.20\.2 is too old.*\n +Fix: nvm install 24/),
    });
  });

  it("shows its name in a terminal, but not in a result that is for programs", () => {
    configure();
    writeFileSync(join(root, "terminal.mjs"), "process.stdout.isTTY = true;");
    const load = process.versions.bun ? "--preload" : "--import";
    const show = (...args: string[]): string =>
      spawnSync(process.execPath, [load, join(root, "terminal.mjs"), main, ...args], {
        cwd: root, encoding: "utf8", env: { ...process.env, CI: "", NO_COLOR: "1" },
      }).stdout;
    expect(show("doctor")).toMatch(/^▟▙ varde 0\.0\.0 · doctor\n\n✓ Node/);
    expect(show("lint")).toMatch(/^▟▙ varde 0\.0\.0 · lint\n\n/);
    for (const args of [["lint", "--json"], ["dump"]]) expect(JSON.parse(show(...args))).toBeTypeOf("object");
  });

  it("explains itself", () => {
    expect(run("--help")).toMatchObject({ status: 0, stdout: expect.stringContaining("varde <command>") });
    expect(run("--version")).toMatchObject({ status: 0, stdout: "0.0.0\n" });
    expect(run()).toMatchObject({ status: 2, stderr: expect.stringContaining("Usage") });
    expect(run("paint")).toMatchObject({ status: 2, stderr: expect.stringContaining("Unknown command: paint") });
    expect(run("--paint")).toMatchObject({ status: 2, stderr: expect.stringContaining("--paint") });
  });
});
