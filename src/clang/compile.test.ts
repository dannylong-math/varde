import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { compileArguments, CompileSettingsError, findFiles } from "./compile.ts";

let root: string;

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "varde-compile-"));
  mkdirSync(join(root, "include/deep"), { recursive: true });
  mkdirSync(join(root, "docs"));
  for (const path of ["include/b.hpp", "include/a.hpp", "include/deep/c.hpp", "include/notes.txt"]) {
    writeFileSync(join(root, path), "");
  }
});

afterAll(() => rmSync(root, { recursive: true }));

describe("findFiles", () => {
  it("returns sorted absolute paths without duplicates", () => {
    const found = findFiles(["../include/**/*.hpp", "../include/a.hpp"], join(root, "docs"));
    expect(found).toEqual(["a.hpp", "b.hpp", "deep/c.hpp"].map((name) => join(root, "include", name)));
  });

  it("returns nothing when nothing matches", () => {
    expect(findFiles(["*.none"], root)).toEqual([]);
  });
});

describe("compileArguments", () => {
  it("turns options into arguments, with paths relative to the root", () => {
    const options = { std: "c++20", includes: ["../include", "/abs"], defines: ["A", "B=1"] };
    expect(compileArguments(options, "/project/docs", "/clang/22")).toEqual([
      "-xc++", "-std=c++20", "-I/project/include", "-I/abs", "-DA", "-DB=1", "-resource-dir", "/clang/22",
    ]);
  });

  it("uses C++23 by default", () => {
    expect(compileArguments({ includes: [], defines: [] }, "/", "/clang/22")).toContain("-std=c++23");
  });
});

describe("compile_commands.json", () => {
  /** The arguments that come from a database with these contents. */
  function args(database: unknown, options: { std?: string; defines?: string[] } = {}): string[] {
    const path = join(root, "compile_commands.json");
    writeFileSync(path, typeof database === "string" ? database : JSON.stringify(database));
    const all = compileArguments(
      { includes: [], defines: [], compileCommands: "compile_commands.json", ...options },
      root,
      "/clang/22",
    );
    return all.slice(1, -2);
  }

  it("takes includes, defines and the standard, and leaves the rest", () => {
    const command = "/usr/bin/c++ -I../include -isystem /opt/lib -DX=1 -U Y --sysroot=/sys -std=c++20 -O2 -o a.o -c a.cpp";
    expect(args([{ directory: "/project/build", command, file: "a.cpp" }])).toEqual([
      "-std=c++20",
      "-I", "/project/include",
      "-isystem", "/opt/lib",
      "-D", "X=1",
      "-U", "Y",
      "--sysroot", "/sys",
    ]);
  });

  it("combines all entries, without repeats, and adds the options", () => {
    const database = [
      { directory: "/a", arguments: ["c++", "-DX", "-Iinc", "a.cpp"] },
      { directory: "/b", arguments: ["c++", "-DX", "-Iinc", "b.cpp"] },
    ];
    expect(args(database, { defines: ["DOCS"] })).toEqual([
      "-std=c++23", "-D", "X", "-I", "/a/inc", "-I", "/b/inc", "-DDOCS",
    ]);
  });

  it("understands quotes and backslashes", () => {
    const command = String.raw`c++ "-DNAME=\"a b\"" '-DRAW=x\y' -DESC=c\ d -I"dir with space"`;
    expect(args([{ directory: "/", command }])).toEqual([
      "-std=c++23", "-D", 'NAME="a b"', "-D", String.raw`RAW=x\y`, "-D", "ESC=c d", "-I", "/dir with space",
    ]);
  });

  it("asks for a choice when the entries use several standards", () => {
    const database = ["c++ -std=c++17", "c++ -std=c++20"].map((command) => ({ directory: "/", command }));
    expect(() => args(database)).toThrow("c++17, c++20");
    expect(args(database, { std: "c++23" })).toEqual(["-std=c++23"]);
  });

  it("ignores an option without its value", () => {
    expect(args([{ directory: "/", command: "c++ -I" }])).toEqual(["-std=c++23"]);
  });

  it("accepts an empty command", () => {
    expect(args([{ directory: "/", command: "" }])).toEqual(["-std=c++23"]);
  });

  it.each([
    ["not JSON", "Cannot read"],
    [[], "no compile commands"],
    [{}, "no compile commands"],
    [[{ command: "c++" }], "an entry without"],
    [[{ directory: "/" }], "an entry without"],
    [[null], "an entry without"],
  ])("rejects %j", (database, message) => {
    expect(() => args(database)).toThrow(CompileSettingsError);
    expect(() => args(database)).toThrow(message);
  });
});
