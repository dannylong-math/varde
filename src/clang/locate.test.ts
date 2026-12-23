import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ClangSetupError, findLibraries, findResourceDir, openClang } from "./locate.ts";
import type { LocateOptions } from "./locate.ts";

// Here a "library" is a text file such as `clang version 22.1.2`; anything else fails to load.
vi.mock("./ffi.ts", () => ({
  loadLibclang: (path: string) => {
    const version = readFileSync(path, "utf8");
    if (!version.startsWith("clang version")) throw new Error(`Cannot load libclang from ${path}`);
    return { path, version, major: Number(/version (\d+)/.exec(version)?.[1]) };
  },
}));

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "varde-locate-"));
});
afterEach(() => rmSync(root, { recursive: true }));

/** Creates a file, with its folders, below the root. */
function file(path: string, text = "not a library"): string {
  const full = join(root, path);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, text);
  return full;
}

function link(path: string, target: string): string {
  const full = join(root, path);
  mkdirSync(dirname(full), { recursive: true });
  symlinkSync(target, full);
  return full;
}

/** Looks for Clang below the root, without the settings of this computer. */
function open(options: LocateOptions = {}): ReturnType<typeof openClang> {
  return openClang({ root, env: {}, platform: "linux", ...options });
}

function failure(options: LocateOptions = {}): ClangSetupError {
  try {
    open(options);
  } catch (error) {
    expect(error).toBeInstanceOf(ClangSetupError);
    return error as ClangSetupError;
  }
  throw new Error("Clang was found");
}

describe("findLibraries", () => {
  const names = (platform: NodeJS.Platform): string[] =>
    findLibraries(platform, root).map((path) => relative(root, path));

  it("puts the newest first on Linux", () => {
    file("usr/lib/llvm-18/lib/libclang.so.1");
    file("usr/lib/x86_64-linux-gnu/libclang-22.so.22");
    file("usr/lib64/libclang.so.21.1");
    file("usr/lib/llvm-9/lib/libclang.so");
    file("usr/local/lib/libclang.so");
    expect(names("linux")).toEqual([
      "usr/lib/x86_64-linux-gnu/libclang-22.so.22",
      "usr/lib64/libclang.so.21.1",
      "usr/lib/llvm-18/lib/libclang.so.1",
      "usr/lib/llvm-9/lib/libclang.so",
      "usr/local/lib/libclang.so",
    ]);
  });

  it("puts the newest first on macOS", () => {
    file("opt/homebrew/opt/llvm@20/lib/libclang.dylib");
    file("opt/homebrew/opt/llvm@22/lib/libclang.dylib");
    file("opt/local/libexec/llvm-21/lib/libclang.dylib");
    expect(names("darwin")).toEqual([
      "opt/homebrew/opt/llvm@22/lib/libclang.dylib",
      "opt/local/libexec/llvm-21/lib/libclang.dylib",
      "opt/homebrew/opt/llvm@20/lib/libclang.dylib",
    ]);
  });

  it("lists a library once, and leaves out other libraries", () => {
    file("usr/lib/x86_64-linux-gnu/libclang-22.so.22");
    link("usr/lib/llvm-22/lib/libclang.so", "../../x86_64-linux-gnu/libclang-22.so.22");
    file("usr/lib/llvm-22/lib/libclang-cpp.so.22.1");
    file("usr/lib/llvm-22/lib/libclangAST.a");
    expect(names("linux")).toEqual(["usr/lib/llvm-22/lib/libclang.so"]);
  });

  it("follows the links that Homebrew makes to its versioned folders", () => {
    file("opt/homebrew/Cellar/llvm/22.1.2/lib/libclang.dylib");
    file("opt/homebrew/Cellar/llvm@20/20.1.8/lib/libclang.dylib");
    link("opt/homebrew/opt/llvm", "../Cellar/llvm/22.1.2");
    link("opt/homebrew/opt/llvm@20", "../Cellar/llvm@20/20.1.8");
    expect(names("darwin")).toEqual([
      "opt/homebrew/opt/llvm/lib/libclang.dylib",
      "opt/homebrew/opt/llvm@20/lib/libclang.dylib",
    ]);
  });

  it("reads the version from the file that a link leads to", () => {
    file("opt/new/libclang.so.22.1");
    link("usr/local/lib/libclang.so", "../../../opt/new/libclang.so.22.1");
    file("usr/lib/llvm-18/lib/libclang.so");
    expect(names("linux")).toEqual(["usr/local/lib/libclang.so", "usr/lib/llvm-18/lib/libclang.so"]);
  });

  it("skips links that lead nowhere", () => {
    link("usr/lib/llvm-22/lib/libclang.so", "libclang.so.1");
    file("usr/lib/llvm-18/lib/libclang.so");
    expect(names("linux")).toEqual(["usr/lib/llvm-18/lib/libclang.so"]);
  });

  it("finds nothing on other systems", () => {
    expect(names("win32")).toEqual([]);
  });
});

describe("findResourceDir", () => {
  it.each([
    ["next to the library", "opt/llvm/lib/libclang.so", "opt/llvm/lib/clang/22"],
    ["with the full version", "opt/llvm/lib/libclang.so", "opt/llvm/lib/clang/22.1.2"],
    ["from lib64", "usr/lib64/libclang.so", "usr/lib/clang/22"],
    ["in Debian's LLVM folder", "usr/lib/x86_64-linux-gnu/libclang-22.so.22", "usr/lib/llvm-22/lib/clang/22"],
  ])("finds it %s", (_, library, resourceDir) => {
    const path = file(library);
    file(`${resourceDir}/include/stddef.h`);
    expect(findResourceDir(path, 22, root)).toBe(join(root, resourceDir));
  });

  it("follows links to the library", () => {
    file("cellar/lib/libclang.so");
    file("cellar/lib/clang/22/include/stddef.h");
    const path = link("bin/libclang.so", "../cellar/lib/libclang.so");
    expect(findResourceDir(path, 22, root)).toBe(join(root, "cellar/lib/clang/22"));
  });

  it("does not accept another version or an empty folder", () => {
    const path = file("opt/llvm/lib/libclang.so");
    file("opt/llvm/lib/clang/21/include/stddef.h");
    file("opt/llvm/lib/clang/22/lib/other");
    expect(findResourceDir(path, 22, root)).toBeNull();
  });
});

describe("openClang", () => {
  /** An installation as LLVM's own packages have it. */
  function install(dir: string, version: number): string {
    file(`${dir}/lib/clang/${version}/include/stddef.h`);
    return file(`${dir}/lib/libclang.so`, `clang version ${version}.1.0`);
  }

  it("uses the newest, and skips what does not work", () => {
    file("usr/lib/llvm-99/lib/libclang.so");
    file("usr/lib/llvm-23/lib/libclang.so", "clang version 23.0.0");
    install("usr/lib/llvm-18", 18);
    const path = install("usr/lib/llvm-22", 22);
    expect(open()).toEqual({
      library: { path, version: "clang version 22.1.0", major: 22 },
      resourceDir: join(root, "usr/lib/llvm-22/lib/clang/22"),
      source: "search",
    });
  });

  it("prefers the option to the environment, and that to searching", () => {
    install("usr/lib/llvm-22", 22);
    const env = { VARDE_LIBCLANG: install("one", 20) };
    expect(open({ env })).toMatchObject({ source: "environment", library: { major: 20 } });
    install("two", 21);
    expect(open({ env, libclang: join(root, "two") })).toMatchObject({ source: "option", library: { major: 21 } });
  });

  it("uses the newest that works in a folder with several", () => {
    file("several/lib/libclang-18.so.18", "clang version 18.1.0");
    file("several/lib/clang/18/include/stddef.h");
    file("several/lib/libclang-22.so.22", "clang version 22.1.0");
    file("several/lib/clang/22/include/stddef.h");
    file("several/lib/libclang-23.so.23");
    link("several/lib/libclang-24.so", "nowhere");
    expect(open({ libclang: join(root, "several") })).toMatchObject({ source: "option", library: { major: 22 } });
    rmSync(join(root, "several/lib/clang"), { recursive: true });
    expect(failure({ libclang: join(root, "several") })).toMatchObject({ part: "headers" });
  });

  it("reads the environment and the platform of the process by default", () => {
    vi.stubEnv("VARDE_LIBCLANG", install("one", 20));
    expect(openClang()).toMatchObject({ source: "environment", library: { major: 20 } });
    vi.unstubAllEnvs();
  });

  it("explains a wrong setting", () => {
    expect(failure({ libclang: join(root, "none") })).toMatchObject({
      part: "library",
      message: `the \`libclang\` option is ${root}/none, which does not exist`,
      fix: expect.stringContaining("Correct the `libclang` option"),
    });
    expect(failure({ env: { VARDE_LIBCLANG: root } }).message).toBe(
      `VARDE_LIBCLANG is ${root}, which has no libclang in it`,
    );
  });

  it("says where it searched", () => {
    expect(failure()).toMatchObject({
      part: "library",
      message: expect.stringContaining(join(root, "usr/lib/llvm-*/lib")),
      fix: expect.stringContaining("sudo apt install clang-22 libclang1-22"),
    });
    expect(failure({ platform: "darwin" }).fix).toBe("brew install llvm");
    expect(failure({ platform: "win32" }).message).toContain("win32");
  });

  it("reports a library that does not load, is too old, or has no version", () => {
    const path = file("usr/lib/llvm-22/lib/libclang.so");
    expect(failure()).toMatchObject({ part: "library", message: expect.stringContaining("Cannot load libclang") });
    writeFileSync(path, "clang version 17.0.6");
    expect(failure().message).toBe(`${path} is clang version 17.0.6, but Clang 18 or newer is needed`);
    writeFileSync(path, "clang version unknown");
    expect(failure().message).toContain("Clang 18 or newer is needed");
  });

  it("reports missing headers rather than another library that does not load", () => {
    file("usr/lib/llvm-99/lib/libclang.so");
    file("usr/lib/llvm-22/lib/libclang.so", "clang version 22.1.0");
    expect(failure()).toMatchObject({
      part: "headers",
      fix: expect.stringContaining("sudo apt install libclang-common-22-dev"),
    });
    file("opt/homebrew/opt/llvm/lib/libclang.dylib", "clang version 22.1.0");
    expect(failure({ platform: "darwin" })).toMatchObject({ part: "headers", fix: "brew install llvm" });
  });
});
