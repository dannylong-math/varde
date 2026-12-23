import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import { expect, it } from "vitest";
import { examplePaths, firstFile, outsideExample } from "./examples.ts";

const paths = (file: string, examples: string[] = []): string[] => examplePaths({ examples }, "/lib/site", file).map((path) => path.replaceAll(sep, "/"));

it("looks in the project and in the folders of `examples`", () => {
  expect(paths("a.cpp", ["../examples"])).toEqual(["/lib/site/a.cpp", "/lib/examples/a.cpp"]);
  expect(paths("../examples/a.cpp", ["../examples"])).toEqual(["/lib/examples/a.cpp", "/lib/examples/a.cpp"]);
});

it("never leaves these folders", () => {
  for (const file of ["../secret", "../site-old/a.cpp", ".."]) expect(paths(file), file).toEqual([]);
  for (const file of ["../../etc/passwd", "/etc/passwd", "a/../../../secret", "../.."]) expect(paths(file, ["examples"]), file).toEqual([]);
});

it("never shows hidden files, unless their folder is one of `examples`", () => {
  for (const file of [".env", "a/.git/config", "./.env", "..a/b.cpp"]) expect(paths(file, ["../examples"]), file).toEqual([]);
  expect(paths("a.cpp", [".examples"])).toEqual(["/lib/site/a.cpp", "/lib/site/.examples/a.cpp"]);
  expect(paths(".examples/a.cpp", [".examples"])).toEqual(["/lib/site/.examples/a.cpp"]);
});

it("follows links only to where the allowed folders really are", () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "varde-examples-")));
  try {
    for (const folder of ["site", "real", "secret"]) mkdirSync(join(root, folder));
    for (const file of ["site/a.cpp", "site/.env", "real/b.cpp", "secret/key"]) writeFileSync(join(root, file), "");
    const links: [string, string][] = [
      ["site/link.cpp", "a.cpp"], ["site/key", "../secret/key"], ["site/folder", "../secret"], ["site/env.txt", ".env"], ["examples", "real"], ["site/b.cpp", "../real/b.cpp"], ["site/gone", "nowhere"],
    ];
    for (const [link, target] of links) symlinkSync(target, join(root, link));
    const first = (file: string, examples: string[] = []): string | null => firstFile(examplePaths({ examples }, join(root, "site"), file));
    expect(first("link.cpp")).toBe(join(root, "site/link.cpp"));
    for (const file of ["key", "folder/key", "env.txt", "b.cpp", "gone"]) expect(first(file), file).toBeNull();
    const outside = (file: string, examples: string[] = []) => outsideExample({ examples }, join(root, "site"), file)?.outside ?? null;
    // Which folder to add: the one that a link leads to. Nothing helps for a hidden file, or for one that isn't there.
    expect([outside("../real/b.cpp"), outside("b.cpp"), outside("../examples/b.cpp")]).toEqual(["../real", "../real", "../examples"]);
    expect([outside(".env"), outside("env.txt"), outside("gone")]).toEqual([null, null, null]);
    // The folder of `examples` can be a link itself.
    expect(first("b.cpp", ["../examples"])).toBe(join(root, "site/b.cpp"));
    expect(first("../examples/b.cpp", ["../examples"])).toBe(join(root, "examples/b.cpp"));
  } finally {
    rmSync(root, { recursive: true });
  }
});
