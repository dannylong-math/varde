import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { expect, it } from "vitest";
import { scanHtml } from "./html.ts";
import { readOutput } from "./output.ts";
import { scanFiles } from "./scan.ts";

it("finds all files, also those whose names begin with a point", async () => {
  const root = mkdtempSync(join(tmpdir(), "varde-output-"));
  try {
    mkdirSync(join(root, ".well-known"));
    mkdirSync(join(root, "a"));
    for (const [path, text] of [[".well-known/security.txt", ""], ["a/index.html", "<p>a</p>"], [".nojekyll", ""]] as const) writeFileSync(join(root, path), text);
    const { files, html, fragments } = await readOutput(root);
    expect([...files].sort()).toEqual([".nojekyll", ".well-known/security.txt", "a/index.html"]);
    expect([...html]).toEqual([["a/index.html", scanHtml("<p>a</p>")]]);
    expect(fragments).toBeNull();
    // Of an old version of the site.
    mkdirSync(join(root, "v1/pagefind"), { recursive: true });
    writeFileSync(join(root, "v1/pagefind/en_1.pf_fragment"), gzipSync('pagefind_dcd{"url":"/old/"}'));
    expect((await readOutput(root)).fragments).toBeNull();
    mkdirSync(join(root, "pagefind/fragment"), { recursive: true });
    writeFileSync(join(root, "pagefind/fragment/en_1.pf_fragment"), gzipSync('pagefind_dcd{"url":"/a/"}'));
    expect((await readOutput(root)).fragments).toEqual([{ url: "/a/" }]);
    writeFileSync(join(root, "a/x y.css"), ".katex {}");
    expect([...(await readOutput(root)).styles]).toEqual([["a/x y.css", ".katex {}"]]);
  } finally {
    rmSync(root, { recursive: true });
  }
});

it("reads pages on several cores with the same result, and says when that fails", async () => {
  const root = mkdtempSync(join(tmpdir(), "varde-output-"));
  try {
    const paths = Array.from({ length: 7 }, (_, at) => `${at}.html`);
    paths.forEach((path, at) => writeFileSync(join(root, path), `<h1 id="p${at}">Page ${at}</h1><a href="/${at}/">x</a>`));
    const alone = await scanFiles(root, paths);
    expect(alone.map(([path, scan]) => [path, scan.ids])).toEqual(paths.map((path, at) => [path, [`p${at}`]]));
    expect(await scanFiles(root, paths, 3)).toEqual(alone);
    await expect(scanFiles(root, [...paths, "none.html"], 3)).rejects.toThrow("none.html");
  } finally {
    rmSync(root, { recursive: true });
  }
});
