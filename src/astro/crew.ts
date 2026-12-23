/**
 * Pages made on several cores: Astro's `experimental.parallelPrerender`. Its workers know nothing of this build, so
 * they get what the pages need from here, and send back what the pages find.
 */
import { BroadcastChannel, getEnvironmentData, receiveMessageOnPort, setEnvironmentData } from "node:worker_threads";
import type { Problem } from "../core/model.ts";
import type { Guide } from "./guides/backlinks.ts";
import type { Loaded } from "./loader.ts";
import type { ProblemSource, Run } from "./run.ts";

/** In the environment of the workers: the module that they load. Without `node:` in the pages, which also servers run. */
export const VARIABLE = "VARDE_WORKER";
/** Of Node's environment data, and of the channel. */
const KEY = "varde";

export interface Shared extends Pick<Run, "options" | "root" | "settings" | "guideSettings"> {
  /** `Loaded` as JSON in UTF-8. All workers read the same memory. */
  loaded: Uint8Array<SharedArrayBuffer>;
}

export type Report =
  | { type: "set" | "add"; source: ProblemSource; problems: readonly Problem[] }
  | { type: "guides"; guides: readonly Guide[] }
  | { type: "search"; hasSearch: boolean }
  | { type: "rendered" };

/** For a worker. Undefined in any other thread or process. */
export const sharedRun = (): Shared | undefined => getEnvironmentData(KEY) as Shared | undefined;

/** What a worker sends. It doesn't have to be received before the worker ends. */
export function openReports(): (report: Report) => void {
  const channel = new BroadcastChannel(KEY);
  // It keeps no worker alive.
  channel.unref();
  return (report) => {
    channel.postMessage(report);
  };
}

/**
 * Prepares for workers that start from now on. Returns what to do when all pages have been made: it puts their reports
 * into `run`.
 */
export function shareRun(run: Run, loaded: Loaded): () => void {
  const { options, root, settings, guideSettings } = run;
  const text = Buffer.from(JSON.stringify(loaded));
  const memory = new Uint8Array(new SharedArrayBuffer(text.length));
  memory.set(text);
  setEnvironmentData(KEY, { options, root, settings, guideSettings, loaded: memory } satisfies Shared);
  process.env[VARIABLE] = new URL(`./worker.${import.meta.url.endsWith(".ts") ? "ts" : "js"}`, import.meta.url).href;
  const channel = new BroadcastChannel(KEY);
  // Without a listener, Node keeps nothing for the loop below.
  channel.onmessage = (event) => take(run, (event as { data: Report }).data);
  channel.unref();
  return () => {
    // The workers have ended, but what they sent last may still wait.
    for (let next = receiveMessageOnPort(channel as never); next; next = receiveMessageOnPort(channel as never)) take(run, next.message as Report);
    channel.close();
    setEnvironmentData(KEY, undefined);
    // eslint-disable-next-line @typescript-eslint/no-dynamic-delete -- `undefined` would become a text
    delete process.env[VARIABLE];
  };
}

function take(run: Run, report: Report): void {
  if (report.type === "set") run.problems.set(report.source, report.problems);
  else if (report.type === "add") for (const problem of report.problems) run.problems.add(report.source, problem);
  else if (report.type === "guides") run.guides = report.guides;
  else if (report.type === "search") run.hasSearch = report.hasSearch;
  else run.hasRendered = true;
}
