/** One of the threads that `scan.ts` starts. */
import { parentPort, workerData } from "node:worker_threads";
import { scanPages } from "./scan.ts";
import type { Task } from "./scan.ts";

parentPort?.postMessage(scanPages(workerData as Task));
