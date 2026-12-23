import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { compileArguments, CompileSettingsError, findDeadLinks, findFiles, patternPlaces } from "./compile.ts";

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

describe("patternPlaces", () => {
  it("says where matching files can be, also when there are none yet", () => {
    const { places, matches } = patternPlaces(["../lib/**/*.hpp", "../lib/*.h", "extra/one.dox"], "/project/docs");
    expect(places).toEqual(["/project/lib", "/project/docs/extra/one.dox"]);
    const paths = ["/project/lib/a.hpp", "/project/lib/deep/b.hpp", "/project/lib/c.h", "/project/docs/extra/one.dox"];
    expect(paths.filter(matches)).toEqual(paths);
    const others = ["/project/lib/deep/c.h", "/project/lib/a.txt", "/project/library/a.hpp", "/project/docs/extra/two.dox", "/project/a.hpp"];
    expect(others.filter(matches)).toEqual([]);
    expect(["/a.hpp", "/deep/b.hpp"].filter(patternPlaces(["/*.hpp"], "/project").matches)).toEqual(["/a.hpp"]);
  });
});

describe("exclude", () => {
  it("takes files out of those that the patterns find", () => {
    const found = findFiles(["include/**/*.hpp"], root, ["include/deep/**", "include/a.hpp"]);
    expect(found).toEqual([join(root, "include/b.hpp")]);
    const { places, matches } = patternPlaces(["include/*.hpp", "include/a.hpp"], root, ["include/a.*"]);
    expect(places).toEqual([join(root, "include")]);
    // It does not match what is in the folder.
    expect(patternPlaces(["include/deep/*.hpp", "include/a.hpp"], root, ["include/*"]).places).toEqual([join(root, "include/deep")]);
    expect(["a.hpp", "b.hpp"].map((name) => matches(join(root, "include", name)))).toEqual([false, true]);
  });
});

describe("findFiles", () => {
  it("returns sorted absolute paths without duplicates", () => {
    const found = findFiles(["../include/**/*.hpp", "../include/a.hpp"], join(root, "docs"));
    expect(found).toEqual(["a.hpp", "b.hpp", "deep/c.hpp"].map((name) => join(root, "include", name)));
  });

  it("returns files only", () => {
    const names = ["a.hpp", "b.hpp", "deep/c.hpp", "notes.txt"];
    expect(findFiles(["include/**"], root)).toEqual(names.map((name) => join(root, "include", name)));
    expect(findFiles(["include"], root)).toEqual([]);
    expect(findFiles(["include/a.hpp"], root)).toEqual([join(root, "include/a.hpp")]);
  });

  it("follows links to folders, and lists each file once", () => {
    const project = mkdtempSync(join(root, "links-"));
    mkdirSync(join(project, "include/real"), { recursive: true });
    mkdirSync(join(project, "elsewhere"));
    writeFileSync(join(project, "include/real/a.hpp"), "");
    writeFileSync(join(project, "elsewhere/b.hpp"), "");
    symlinkSync("../elsewhere", join(project, "include/linked"));
    symlinkSync("real", join(project, "include/alias"));
    symlinkSync("..", join(project, "include/real/loop"));
    symlinkSync("nowhere.hpp", join(project, "include/dead.hpp"));
    symlinkSync("/dev/null", join(project, "include/device.hpp"));
    const found = findFiles(["include/**/*.hpp"], project);
    expect(found).toEqual([join(project, "include/linked/b.hpp"), join(project, "include/real/a.hpp")]);
    symlinkSync("nowhere", join(project, "include/.#lock.hpp"));
    symlinkSync("nowhere", join(project, "include/dead.txt"));
    expect(findDeadLinks(["include/**/*.hpp", "include/*.hpp"], project)).toEqual([join(project, "include/dead.hpp")]);
    // The path without a link wins, also when it comes later.
    expect(findFiles(["include/a*/*.hpp", "include/real/*.hpp"], project)).toEqual([join(project, "include/real/a.hpp")]);
  });

  it("leaves out hidden folders and node_modules, unless they are named", () => {
    const project = mkdtempSync(join(root, "hidden-"));
    for (const dir of [".cache", "node_modules"]) {
      mkdirSync(join(project, dir));
      writeFileSync(join(project, dir, "a.hpp"), "");
    }
    expect(findFiles(["**/*.hpp"], project)).toEqual([]);
    expect(findFiles([".cache/*.hpp", "node_modules/*.hpp"], project)).toHaveLength(2);
  });

  it("returns nothing when nothing matches", () => {
    expect(findFiles(["none/**/*.hpp", "none.hpp"], root)).toEqual([]);
    expect(findFiles(["*.none"], root)).toEqual([]);
  });
});

describe("compileArguments", () => {
  it("turns options into arguments, with paths relative to the root", () => {
    const options = { std: "c++20", includes: ["../include", "/abs"], defines: ["A", "B=1"], arguments: ["-stdlib=libc++"] };
    expect(compileArguments(options, "/project/docs", "/clang/22")).toEqual([
      "-xc++", "-std=c++20", "-I/project/include", "-I/abs", "-DA", "-DB=1", "-stdlib=libc++", "-resource-dir", "/clang/22",
    ]);
  });

  it("resolves paths in other arguments, wherever varde runs", () => {
    const [root, file] = [mkdtempSync(join(tmpdir(), "varde-args-")), "here.hpp"];
    writeFileSync(join(root, file), "");
    const read = (args: string[]) => compileArguments({ includes: [], defines: [], arguments: args }, root, "/clang/22").slice(2, -2);
    expect(read(["-Iinc", "-I", "inc", "-isystem", "/abs", "-isysteminc", "--sysroot=inc", "-isysroot", "../inc"])).toEqual([
      `-I${root}/inc`, "-I", `${root}/inc`, "-isystem", "/abs", `-isystem${root}/inc`, `--sysroot=${root}/inc`, "-isysroot", join(root, "../inc"),
    ]);
    // Clang can find these in its include folders.
    expect(read(["-include", file, "-include", "other.hpp", "-imacros", file])).toEqual(["-include", join(root, file), "-include", "other.hpp", "-imacros", join(root, file)]);
    const others = ["-I=inc", "-Xclang", "-I", "-Xclang", "/inc", "-DA=b", "-stdlib=libc++", "-F"];
    expect(read(others)).toEqual(others);
    rmSync(root, { recursive: true });
  });

  it("uses C++23 by default", () => {
    expect(compileArguments({ includes: [], defines: [], arguments: [] }, "/", "/clang/22")).toContain("-std=c++23");
  });
});

describe("compile_commands.json", () => {
  /** The arguments that come from a database with these contents. */
  function args(database: unknown, options: { std?: string; defines?: string[] } = {}): string[] {
    const path = join(root, "compile_commands.json");
    writeFileSync(path, typeof database === "string" ? database : JSON.stringify(database));
    const all = compileArguments(
      { includes: [], defines: [], arguments: [], compileCommands: "compile_commands.json", ...options },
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

  it("leaves out commands that compile C or assembly", () => {
    const entry = (command: string, file: string): object => ({ directory: "/", command, file });
    const cpp = entry("c++ -DCPP -std=c++20 -c a.cpp", "a.cpp");
    const others = [
      entry("cc -DC -std=c11 -c b.c", "b.c"),
      entry("cc -DC -c b.c", "b.c"),
      entry("clang -DC -x c -c b.inc", "b.inc"),
      entry("clang -DC -xc -c b.inc", "b.inc"),
      entry("cc -DC -c start.S", "start.S"),
    ];
    expect(args([...others, cpp])).toEqual(["-std=c++20", "-D", "CPP"]);
    expect(() => args(others)).toThrow("no C++");
  });

  it("knows C++ in a file that is called .c", () => {
    expect(args([{ directory: "/", command: "clang++ -DX -c a.c", file: "a.c" }])).toContain("X");
    expect(args([{ directory: "/", command: "clang -x c++ -DX -c a.c", file: "a.c" }])).toContain("X");
    expect(args([{ directory: "/", command: "clang -std=gnu++20 -DX -c a.c", file: "a.c" }])).toContain("X");
  });

  it("uses the last standard in a command, in every spelling", () => {
    expect(args([{ directory: "/", command: "c++ -std=c++17 -std=gnu++20" }])).toEqual(["-std=gnu++20"]);
    expect(args([{ directory: "/", command: "c++ --std=c++20" }])).toEqual(["-std=c++20"]);
    expect(args([{ directory: "/", command: "c++ --std c++20" }])).toEqual(["-std=c++20"]);
  });

  it("keeps the choice of standard library", () => {
    expect(args([{ directory: "/", command: "c++ -stdlib=libc++" }])).toEqual(["-std=c++23", "-stdlib=libc++"]);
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
