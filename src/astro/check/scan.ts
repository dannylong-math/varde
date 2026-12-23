/** Reads the finished pages for the check, those of a large site on several cores. */
import { readFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { join } from "node:path";
import { Worker } from "node:worker_threads";
import { scanHtml } from "./html.ts";
import type { Scan } from "./html.ts";

/** What a worker gets. */
export interface Task {
  folder: string;
  paths: string[];
}

export const scanPages = ({ folder, paths }: Task): Scan[] => paths.map((path) => scanHtml(readFileSync(join(folder, path), "utf8")));

/** Starting a worker takes about as long as reading some hundred pages. More than four are hardly faster. */
const crewFor = (pages: number): number => (pages <= 500 ? 1 : Math.max(1, Math.min(4, availableParallelism() - 1)));

/** The pages in the order of `paths`. */
export async function scanFiles(folder: string, paths: readonly string[], crew: number = crewFor(paths.length)): Promise<[path: string, scan: Scan][]> {
  // In turns, because large pages are often next to each other.
  const tasks = Array.from({ length: crew }, (_, turn): Task => ({ folder, paths: paths.filter((_path, at) => at % crew === turn) }));
  const results = crew === 1 ? tasks.map(scanPages) : await Promise.all(tasks.map(inWorker));
  return paths.map((path, at) => [path, results[at % crew]?.[Math.floor(at / crew)] as Scan]);
}

// Compiled, it is JavaScript, like this file.
const MODULE = new URL(`./scan-worker.${import.meta.url.endsWith(".ts") ? "ts" : "js"}`, import.meta.url);

const inWorker = (task: Task): Promise<Scan[]> =>
  new Promise((resolve, reject) => {
    // Without the flags of this process: `--input-type` is not allowed for a file.
    new Worker(MODULE, { workerData: task, execArgv: [] })
      .once("message", resolve)
      .once("error", reject)
      // After a message, this does nothing.
      .once("exit", (code) => reject(new Error(`The thread that reads the pages has ended with code ${code}`)));
  });
