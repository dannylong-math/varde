/**
 * Has to be loaded before anything asks for the current run. One of Astro's workers has none of its own, and gets it
 * here. The variable is set only while workers make pages: see `crew.ts`.
 */
import { currentRun } from "./run.ts";

// Not every server has `process`, or all of it.
const { process } = globalThis as { process?: { env?: Record<string, string | undefined> } };
const worker = process?.env?.["VARDE_WORKER"];
// eslint-disable-next-line varde/boundaries -- always worker.ts, which Vite must not put into the pages: it uses `node:`
if (worker && !currentRun()) await import(/* @vite-ignore */ worker);
