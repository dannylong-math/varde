/** Finds the pictures of `@image`, and what they are called on the site. */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { basename, extname, relative, sep } from "node:path";
import type { Files } from "../core/build/files.ts";
import type { ResolvedOptions } from "../core/options.ts";
import { examplePaths, firstFile, outsideExample } from "./examples.ts";
import { imageSize } from "./image-size.ts";

/** What browsers show, by the ending of the file. */
export const PICTURE_TYPES: Readonly<Record<string, string>> = {
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".svg": "image/svg+xml", ".webp": "image/webp", ".avif": "image/avif",
};

export interface Pictures {
  find: Files["picture"];
  /** Absolute paths by the names on the site. */
  files: Record<string, string>;
}

/** The same rules as for examples: nothing hidden, and nothing outside the folders. `note` gets every path where one was looked for. */
export function pictures({ comments: { images } }: Pick<ResolvedOptions, "comments">, root: string, note: (path: string) => void): Pictures {
  const files: Record<string, string> = {};
  const known = new Map<string, ReturnType<Files["picture"]>>();
  const search = (file: string): ReturnType<Files["picture"]> => {
    // First, so that nothing else is ever read or named.
    if (!Object.hasOwn(PICTURE_TYPES, extname(file).toLowerCase())) return { wrong: "browsers don't show such files" };
    const candidates = examplePaths({ examples: images }, root, file);
    candidates.forEach(note);
    const path = firstFile(candidates);
    if (path === null) return outsideExample({ examples: images }, root, file);
    const type = extname(path).toLowerCase();
    // Astro does not find a file again whose name has `%` or `#`.
    const name = basename(path, extname(path)).replace(/[^\w.-]+/g, "-");
    let asset = name + type;
    // Some file systems take `A.png` and `a.png` for the same.
    const isTaken = Object.entries(files).some(([name, other]) => name.toLowerCase() === asset.toLowerCase() && other !== path);
    if (isTaken) {
      const hash = createHash("sha256").update(relative(root, path).replaceAll(sep, "/")).digest("hex").slice(0, 8);
      asset = `${name}-${hash}${type}`;
    }
    files[asset] = path;
    return { asset, size: imageSize(readFileSync(path)) };
  };
  return {
    files,
    find: (file) => {
      const found = known.has(file) ? (known.get(file) as ReturnType<Files["picture"]>) : search(file);
      known.set(file, found);
      return found;
    },
  };
}
