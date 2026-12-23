/** Reads a finished build from disk, for the check. */
import { readdirSync, readFileSync } from "node:fs";
import { join, sep } from "node:path";
import { gunzipSync } from "node:zlib";
import { MENUS } from "../urls.ts";
import type { Fragment, Output } from "./check.ts";
import { scanFiles } from "./scan.ts";

/** Only this much of a site is read: its HTML and CSS, the rest of a long sidebar, the names of its files, and Pagefind's index. */
export async function readOutput(folder: string): Promise<Required<Pick<Output, "html" | "files" | "fragments" | "styles" | "menus">>> {
  // Not with a pattern: those leave out `.well-known`.
  const files = readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name).slice(join(folder, "x").length - 1).replaceAll(sep, "/"));
  const html = files.filter((path) => path.endsWith(".html"));
  // Only the index of this site: others can be further down, such as in the pages of an old version.
  const fragments = files.filter((path) => path.startsWith("pagefind/") && path.endsWith(".pf_fragment")).map((path) => readFragment(join(folder, path)));
  const read = (path: string): [string, string] => [path, readFileSync(join(folder, path), "utf8")];
  return {
    files,
    html: await scanFiles(folder, html),
    styles: new Map(files.filter((path) => path.endsWith(".css")).map(read)),
    menus: new Map(files.filter((path) => path.endsWith(".json") && path.includes(`${MENUS}/`)).map(read)),
    fragments: fragments.length === 0 ? null : fragments,
  };
}

/** Compressed JSON, after a mark. */
function readFragment(path: string): Fragment {
  const text = gunzipSync(readFileSync(path)).toString("utf8");
  return JSON.parse(text.slice(text.indexOf("{"))) as Fragment;
}
