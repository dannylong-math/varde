import { mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { patternPlaces } from "../clang/compile.ts";
import { watchFiles } from "./watch.ts";
import type { Watcher } from "./watch.ts";

let root: string;
let watcher: Watcher | null;
const seen: string[] = [];
const onError = vi.fn();
const at = (path: string): string => join(root, path);
function put(path: string, text = "x"): void {
  mkdirSync(dirname(at(path)), { recursive: true });
  writeFileSync(at(path), text);
}
/** Saves as most editors do. */
function replace(path: string, text: string): void {
  put("tmp~", text);
  renameSync(at("tmp~"), at(path));
}
/** Older than what is watched from now on. */
async function start(...patterns: string[]): Promise<Watcher> {
  await sleep(50);
  watcher = watchFiles(patternPlaces(patterns, root), (path) => seen.push(path.slice(root.length + 1)), onError);
  await sleep(300);
  expect(seen).toEqual([]);
  return watcher;
}
async function expectSeen(action: () => void, ...paths: string[]): Promise<void> {
  seen.length = 0;
  action();
  await expect.poll(() => paths.filter((path) => !seen.includes(path)), { timeout: 5000 }).toEqual([]);
  // Whatever else belongs to it.
  await sleep(300);
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "varde-watch-"));
  watcher = null;
  seen.length = 0;
});
afterEach(() => {
  watcher?.close();
  rmSync(root, { recursive: true });
  expect(onError).not.toHaveBeenCalled();
});

it("notices matching files that are made, changed, moved with their folder and deleted", async () => {
  put("lib/a.hpp");
  await start("lib/**/*.hpp");
  await expectSeen(() => put("lib/a.hpp", "y"), "lib/a.hpp");
  await expectSeen(() => replace("lib/a.hpp", "z"), "lib/a.hpp");
  await expectSeen(() => replace("lib/a.hpp", "zz"), "lib/a.hpp");
  await expectSeen(() => put("lib/new/deep/b.hpp"), "lib/new/deep/b.hpp");
  await expectSeen(() => renameSync(at("lib/new"), at("lib/old")), "lib/new/deep/b.hpp", "lib/old/deep/b.hpp");
  await expectSeen(() => rmSync(at("lib/old/deep/b.hpp")), "lib/old/deep/b.hpp");
  watcher?.close();
  seen.length = 0;
  put("lib/a.hpp", "closed");
  await sleep(400);
  expect(seen).toEqual([]);
});

it("does not even follow other files, of which there may be too many", async () => {
  put("lib/a.hpp");
  for (let i = 0; i < 200; i++) put(`lib/build/${i}.o`);
  for (const folder of ["node_modules", ".git"]) put(`lib/${folder}/deep/a.hpp`);
  const count = (): number => process.platform !== "linux" ? 0 : watchesOf();
  const before = count();
  await start("lib/**/*.hpp");
  expect(count() - before).toBeLessThan(10);
  await expectSeen(() => {
    for (const path of ["build/1.o", "build/new.o", "node_modules/deep/a.hpp", ".git/deep/a.hpp"]) put(`lib/${path}`, "changed");
    put("lib/a.hpp", "last");
  }, "lib/a.hpp");
  expect(new Set(seen)).toEqual(new Set(["lib/a.hpp"]));
});

/** How many files and folders this process watches. */
function watchesOf(): number {
  return readdirSync("/proc/self/fdinfo").reduce((sum, fd) => {
    try {
      return sum + (readFileSync(`/proc/self/fdinfo/${fd}`, "utf8").match(/^inotify/gm)?.length ?? 0);
    } catch {
      return sum;
    }
  }, 0);
}

it("follows links, but not in circles", async () => {
  put("real/a.hpp");
  put("other/b.hpp");
  mkdirSync(at("lib"));
  symlinkSync(at("real"), at("lib/link"));
  symlinkSync(at("lib"), at("lib/circle"));
  symlinkSync(at("nowhere"), at("lib/broken"));
  symlinkSync(at("other/b.hpp"), at("lib/b.hpp"));
  await start("lib/**/*.hpp");
  await expectSeen(() => put("real/a.hpp", "y"), "lib/link/a.hpp");
  await expectSeen(() => replace("other/b.hpp", "y"), "lib/b.hpp");
  expect(seen).not.toContain("lib/circle/b.hpp");
});

it("goes on when a folder of the patterns is deleted and made again, or made later", async () => {
  put("lib/a.hpp");
  await start("lib/*.hpp", "later/deep/*.hpp");
  await expectSeen(() => rmSync(at("lib"), { recursive: true }), "lib/a.hpp");
  await expectSeen(() => put("lib/a.hpp"), "lib/a.hpp");
  await expectSeen(() => put("lib/a.hpp", "y"), "lib/a.hpp");
  await expectSeen(() => put("later/deep/b.hpp"), "later/deep/b.hpp");
  await expectSeen(() => put("later/deep/b.hpp", "y"), "later/deep/b.hpp");
});

it("notices single files, whatever happens to their folders", async () => {
  put("lib/a.hpp");
  put("one.dox");
  put("build/commands.json");
  put("lib/part.inl");
  const { add } = await start("lib/*.hpp", "one.dox");
  add([at("build/commands.json"), at("missing/deep/a.h"), at("lib/part.inl"), at("lib/a.hpp")], Date.now());
  await expectSeen(() => put("one.dox", "y"), "one.dox");
  await expectSeen(() => put("lib/part.inl", "y"), "lib/part.inl");
  await expectSeen(() => rmSync(at("build"), { recursive: true }), "build/commands.json");
  await expectSeen(() => put("build/commands.json"), "build/commands.json");
  await expectSeen(() => put("build/commands.json", "y"), "build/commands.json");
  await expectSeen(() => put("missing/deep/a.h"), "missing/deep/a.h");
  // The system tells about this one, so nobody has to look.
  await expectSeen(() => put("lib/a.hpp", "y"), "lib/a.hpp");
});

it("notices what has changed before it knew the file, and nothing older", async () => {
  put("lib/a.hpp");
  put("old.h");
  put("new.h");
  const { add } = await start("lib/*.hpp");
  const since = Date.now();
  put("new.h", "y");
  add([at("old.h"), at("new.h")], since);
  expect(seen).toEqual(["new.h"]);
  add([at("new.h")], since);
  await sleep(400);
  expect(seen).toEqual(["new.h"]);
});
