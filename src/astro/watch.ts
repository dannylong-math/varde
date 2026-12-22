/** Follows files on disk for the live preview. */
import { realpathSync, statSync } from "node:fs";
import type { Stats } from "node:fs";
import { dirname, sep } from "node:path";
import { watch } from "chokidar";
import type { patternPlaces } from "../clang/compile.ts";

export interface Watcher {
  /**
   * Follows these files too, and tells at once about those that have changed since.
   *
   * @param paths Absolute. Those that don't exist count too, as they may be made later.
   * @param since When they were read, in milliseconds as `Date.now()` gives them.
   */
  add: (paths: readonly string[], since: number) => void;
  close: () => void;
}

/** Milliseconds between two looks at single files. Hundreds of them take about one millisecond. */
const PAUSE = 250;
/** How coarse the times of files are. Reading once too often does no harm. */
const TOLERANCE = 20;

/**
 * In the folders of the patterns, the system tells about changes. Not through Vite's watcher, which would follow each
 * file there, and not only those that match: with a build folder beside the headers, more than a system allows.
 *
 * Single files are looked at again and again. That also works when the folder of a file is deleted and made again, or
 * does not exist yet, as is usual for what a build makes.
 *
 * @param onChange Called with each file that was made, changed or deleted. With a folder of the patterns too, when
 *   that is made or deleted as a whole.
 * @param onError Called when the system does not follow the folders.
 */
export function watchFiles({ places, matches }: ReturnType<typeof patternPlaces>, onChange: (path: string) => void, onError: (error: Error) => void): Watcher {
  const started = Date.now();
  // A pattern without a wildcard is a file.
  const folders = places.filter((place) => !matches(place));
  /** What is looked at, and how it was the last time. */
  const known = new Map<string, string | null>();
  let isReady = false;

  const isLeftOut = (path: string): boolean =>
    folders.every((folder) => !path.startsWith(folder + sep) || HIDDEN.test(path.slice(folder.length)));
  // It says too early that it is ready when one is missing. `look` adds those.
  const watcher = watch(folders.filter((folder) => stateOf(folder, true) !== null), {
    // The same as `findFiles` leaves out, and files that the patterns don't name.
    ignored: (path, stats) => stats !== undefined && !folders.includes(path) && (stats.isFile() ? !matches(path) : isLeftOut(path) || isCircle(path)),
    alwaysStat: true,
    // That would hold back deletions, and whoever reads the files waits anyway.
    atomic: false,
  });
  watcher.on("ready", () => (isReady = true));
  watcher.on("error", (error) => onError(error as Error));
  watcher.on("all", (event, path, stats) => {
    // The files in a folder have events of their own.
    if (event.endsWith("Dir")) return;
    // At the start, all files are new to it.
    if (event === "add" && !isReady && stats && !isNewer(stats, started)) return;
    onChange(path);
  });

  const look = (): void => {
    for (const [path, before] of known) {
      const isFolder = folders.includes(path);
      const now = stateOf(path, isFolder);
      if (now === before) continue;
      known.set(path, now);
      if (isFolder) {
        // It has lost the old folder.
        watcher.unwatch(path);
        if (now !== null) watcher.add(path);
      }
      onChange(path);
    }
  };
  const add = (paths: readonly string[], since: number): void => {
    for (const path of paths) {
      if (known.has(path) || (matches(path) && !isLeftOut(path))) continue;
      known.set(path, stateOf(path, false));
      const stats = statsOf(path);
      if (stats && isNewer(stats, since)) onChange(path);
    }
  };
  for (const folder of folders) known.set(folder, stateOf(folder, true));
  add(places.filter((place) => !folders.includes(place)), started);
  const timer = setInterval(look, PAUSE);

  return {
    add,
    close() {
      clearInterval(timer);
      void watcher.close();
    },
  };
}

/** Folders that are never looked into. */
const HIDDEN = /[/\\](?:\.|node_modules(?:[/\\]|$))/;

const isNewer = ({ ctimeMs, mtimeMs }: Stats, since: number): boolean => Math.max(ctimeMs, mtimeMs) > since - TOLERANCE;

/** Differs when the file has changed, or when it is another folder. Null when there is none. */
function stateOf(path: string, isFolder: boolean): string | null {
  const stats = statsOf(path);
  if (!stats) return null;
  return isFolder ? String(stats.ino) : [stats.ino, stats.size, stats.mtimeMs, stats.ctimeMs].join();
}

function statsOf(path: string): Stats | null {
  try {
    return statSync(path, { throwIfNoEntry: false }) ?? null;
  } catch {
    // Not allowed to look, for example.
    return null;
  }
}

/** Whether this is a link to a folder that it is in, which would go on for ever. */
function isCircle(path: string): boolean {
  try {
    const real = realpathSync(path);
    return realpathSync(dirname(path)) === real || realpathSync(dirname(path)).startsWith(real + sep);
  } catch {
    // It leads nowhere, or has just been deleted.
    return false;
  }
}
