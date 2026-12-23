import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { readOutput } from "./output.ts";

it("finds all files, also those whose names begin with a point", () => {
  const root = mkdtempSync(join(tmpdir(), "varde-output-"));
  try {
    mkdirSync(join(root, ".well-known"));
    mkdirSync(join(root, "a"));
    for (const [path, text] of [[".well-known/security.txt", ""], ["a/index.html", "<p>a</p>"], [".nojekyll", ""]] as const) writeFileSync(join(root, path), text);
    const { files, html, fragments } = readOutput(root);
    expect([...files].sort()).toEqual([".nojekyll", ".well-known/security.txt", "a/index.html"]);
    expect([...html]).toEqual([["a/index.html", "<p>a</p>"]]);
    expect(fragments).toBeNull();
  } finally {
    rmSync(root, { recursive: true });
  }
});
