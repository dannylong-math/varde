import { execFileSync, fork, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Readable } from "node:stream";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterEach, beforeEach, expect, it } from "vitest";
import { parseOptions } from "../core/options.ts";
import type { VardeOptions } from "../core/options.ts";
import { readAll } from "./loader.ts";
import type { Loaded } from "./loader.ts";
import { createReader } from "./reader.ts";
import type { Reader } from "./reader.ts";

let root: string;
let reader: Reader;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "varde-reader-"));
  reader = createReader();
  writeFileSync(join(root, "a.hpp"), "#pragma once\n/// All.\nnamespace f {\n/// One.\nvoid one();\n}\n");
});
afterEach(() => {
  reader.close();
  rmSync(root, { recursive: true });
});

const request = (changes: Partial<VardeOptions> = {}) => ({ options: parseOptions({ headers: ["*.hpp"], namespaces: ["f"], ...changes }), root });
const namesIn = (json: string): string[] => Object.values((JSON.parse(json) as Loaded).model.symbols).map(({ name }) => name).sort();

it("reads the same in another process, again and again", async () => {
  const { json, inputs } = await reader.read(request());
  expect(json).toBe(JSON.stringify(readAll(request().options, root)));
  expect(inputs).toEqual([join(root, "a.hpp")]);
  writeFileSync(join(root, "b.hpp"), "namespace f { void two(); }\n");
  expect(namesIn((await reader.read(request())).json)).toEqual(["f", "one", "two"]);
});

it("explains what is wrong with the setup, and stays usable", async () => {
  await expect(reader.read(request({ compile: { compileCommands: "none.json" } }))).rejects.toThrow(/^Cannot read .*none\.json: [^\n]*$/);
  expect(namesIn((await reader.read(request())).json)).toEqual(["f", "one"]);
});

it("survives a crash", async () => {
  // Crashes as libclang would, but only the first time.
  const crash = join(root, "crash.mjs");
  writeFileSync(crash, `
import { existsSync, writeFileSync } from "node:fs";
process.on("message", ({ root }) => {
  if (existsSync(root + "/crashed")) return process.send({ json: "fine", inputs: [] });
  writeFileSync(root + "/crashed", "");
  process.kill(process.pid, "SIGSEGV");
});
`);
  const fragile = createReader(pathToFileURL(crash));
  await expect(fragile.read(request())).rejects.toThrow(/has crashed \(SIGSEGV\)/);
  expect(await fragile.read(request())).toEqual({ json: "fine", inputs: [] });
  fragile.close();
});

it("starts no process after it has been closed", async () => {
  await reader.read(request());
  reader.close();
  await expect(reader.read(request())).rejects.toThrow("closed");
});

it("prints nothing when the server ends during a reading", async () => {
  const child = fork(fileURLToPath(new URL("reader-process.ts", import.meta.url)), { stdio: ["ignore", "ignore", "pipe", "ipc"], execArgv: [] });
  const stderr = child.stderr as Readable;
  let printed = "";
  stderr.on("data", (data: Buffer) => (printed += data.toString()));
  child.send(request());
  child.disconnect();
  const [[code]] = await Promise.all([once(child, "exit"), once(stderr, "end")]);
  expect([printed, code]).toEqual(["", 0]);
});

it("ends with the process that started it, whatever ends that", async () => {
  const parent = join(root, "parent.mjs");
  writeFileSync(parent, `
import { createReader } from ${JSON.stringify(fileURLToPath(new URL("reader.ts", import.meta.url)))};
await createReader().read(${JSON.stringify(request())});
console.log("ready");
setInterval(() => {}, 1000);
`);
  const process_ = spawn("node", [parent], { stdio: ["ignore", "pipe", "inherit"] });
  await once(process_.stdout, "data");
  const children = execFileSync("ps", ["-A", "-o", "pid=,ppid="], { encoding: "utf8" }).trim().split("\n")
    .map((line) => line.trim().split(/\s+/).map(Number)).filter(([, above]) => above === process_.pid).map(([pid]) => pid as number);
  expect(children).toHaveLength(1);
  process_.kill("SIGKILL");
  const isAlive = (pid: number): boolean => {
    try {
      return process.kill(pid, 0);
    } catch {
      return false;
    }
  };
  await expect.poll(() => children.some(isAlive), { timeout: 10_000 }).toBe(false);
});
