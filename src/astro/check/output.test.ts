import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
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
    // Of an old version of the site.
    mkdirSync(join(root, "v1/pagefind"), { recursive: true });
    writeFileSync(join(root, "v1/pagefind/en_1.pf_fragment"), gzipSync('pagefind_dcd{"url":"/old/"}'));
    expect(readOutput(root).fragments).toBeNull();
    mkdirSync(join(root, "pagefind/fragment"), { recursive: true });
    writeFileSync(join(root, "pagefind/fragment/en_1.pf_fragment"), gzipSync('pagefind_dcd{"url":"/a/"}'));
    expect(readOutput(root).fragments).toEqual([{ url: "/a/" }]);
    writeFileSync(join(root, "a/x y.css"), ".katex {}");
    expect([...readOutput(root).styles]).toEqual([["a/x y.css", ".katex {}"]]);
  } finally {
    rmSync(root, { recursive: true });
  }
});
