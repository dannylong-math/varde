/**
 * Reads the headers in another process, for the development server. Reading keeps a process busy for a second or
 * more, in which the server would not answer, and a crash of libclang would end it.
 *
 * The process stays for the next reading, which is faster than the first, until `close` or the end of this one.
 */
import { fork } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { fileURLToPath } from "node:url";
import type { ResolvedOptions } from "../core/options.ts";

export interface Reading {
  /** `Loaded` as JSON. */
  json: string;
  /** See `Project` in `src/load`. */
  inputs: string[];
}

/** What the processes send each other. */
export interface Request {
  options: ResolvedOptions;
  root: string;
}
export type Answer = Reading | { error: string };

export interface Reader {
  /** One at a time. Rejects when the headers can't be read, and when the process crashes. The next reading starts another one. */
  read: (request: Request) => Promise<Reading>;
  /** Ends the process, and starts no other. */
  close: () => void;
}

// Compiled, it is JavaScript, like this file.
const MODULE = new URL(`./reader-process.${import.meta.url.endsWith(".ts") ? "ts" : "js"}`, import.meta.url);

export function createReader(module: URL = MODULE): Reader {
  let child: ChildProcess | null = null;
  let isClosed = false;

  const start = (): ChildProcess => {
    // Without this process's own arguments, such as the port of a debugger.
    const started = fork(fileURLToPath(module), [], { execArgv: [], stdio: ["ignore", "inherit", "inherit", "ipc"] });
    // Also when nobody waits for an answer: without a listener, an error would end the server.
    started.on("error", () => {});
    started.once("exit", () => {
      if (child === started) child = null;
    });
    return started;
  };

  return {
    read: (request) =>
      new Promise((resolve, reject) => {
        if (isClosed) {
          reject(new Error("The reader has been closed"));
          return;
        }
        const worker = (child ??= start());
        const finish = (): void => {
          worker.off("message", onMessage).off("exit", onExit).off("error", onError);
        };
        const onMessage = (answer: Answer): void => {
          finish();
          if ("error" in answer) reject(new Error(answer.error));
          else resolve(answer);
        };
        const onExit = (code: number | null, signal: string | null): void => {
          finish();
          reject(new Error(`The process that reads the headers has crashed (${signal ?? `exit code ${code}`})`));
        };
        const onError = (error: Error): void => {
          finish();
          // It could not start, or does not listen any more.
          if (child === worker) child = null;
          worker.kill();
          reject(error);
        };
        worker.on("message", onMessage).on("exit", onExit).on("error", onError);
        worker.send(request);
      }),
    close() {
      isClosed = true;
      child?.kill();
    },
  };
}
