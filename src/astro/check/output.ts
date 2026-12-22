/** Reads a finished build from disk, for the check. */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, sep } from "node:path";
import { gunzipSync } from "node:zlib";
import type { Fragment, Output } from "./check.ts";

/** Only this much of a site is read: its HTML, the names of its files, and Pagefind's index. */
export function readOutput(folder: string): Pick<Output, "html" | "files" | "fragments"> {
  // Not with a pattern: those leave out `.well-known`.
  const files = readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name).slice(join(folder, "x").length - 1).replaceAll(sep, "/"));
  const html = files.filter((path) => path.endsWith(".html"));
  return {
    files,
    html: html.map((path): [string, string] => [path, readFileSync(join(folder, path), "utf8")]),
    fragments: existsSync(join(folder, "pagefind")) ? files.filter((path) => path.endsWith(".pf_fragment")).map((path) => readFragment(join(folder, path))) : null,
  };
}

/** Compressed JSON, after a mark. */
function readFragment(path: string): Fragment {
  const text = gunzipSync(readFileSync(path)).toString("utf8");
  return JSON.parse(text.slice(text.indexOf("{"))) as Fragment;
}
