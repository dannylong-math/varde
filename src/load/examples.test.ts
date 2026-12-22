import { sep } from "node:path";
import { expect, it } from "vitest";
import { examplePaths } from "./examples.ts";

const paths = (file: string, examples: string[] = []): string[] => examplePaths({ examples }, "/lib/site", file).map((path) => path.replaceAll(sep, "/"));

it("looks in the project and in the folders of `examples`", () => {
  expect(paths("a.cpp", ["../examples"])).toEqual(["/lib/site/a.cpp", "/lib/examples/a.cpp"]);
  expect(paths("../examples/a.cpp", ["../examples"])).toEqual(["/lib/examples/a.cpp", "/lib/examples/a.cpp"]);
  expect(paths("..a/b.cpp")).toEqual(["/lib/site/..a/b.cpp"]);
});

it("never leaves these folders", () => {
  for (const file of ["../secret", "../site-old/a.cpp", ".."]) expect(paths(file), file).toEqual([]);
  for (const file of ["../../etc/passwd", "/etc/passwd", "a/../../../secret", "../.."]) expect(paths(file, ["examples"]), file).toEqual([]);
});
