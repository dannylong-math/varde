/**
 * Live preview: reads the headers again when a file changes that decides about the pages, and shows the result.
 *
 * What is shown is always a complete model. Code with errors gives an incomplete one, so it does not replace what is
 * shown. The errors are then in the terminal and in a notice on the pages, until the next good save.
 */
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { patternPlaces } from "../clang/compile.ts";
import { formatProblem } from "../core/format.ts";
import type { Problem } from "../core/model.ts";
import { Latest } from "./latest.ts";
import type { Loaded } from "./loader.ts";
import type { Reader, Reading } from "./reader.ts";
import { isCI, logProblems, showModel } from "./run.ts";
import type { Log, Run } from "./run.ts";

/** Long enough for the steps in which editors save a file, and too short to notice. */
const DELAY = 60;
/** A single missing brace can give hundreds of errors. */
const SHOWN = 5;

const CONFIG_FILE = "varde.config.mjs";

/** How Astro is asked to call the loader, when the headers have been read already. */
export const REFRESH = { loaders: ["varde"], context: { varde: "is-read" } };

/** What the pages show about the preview itself. See `notice.ts`. */
export interface Notice {
  title: string;
  lines: string[];
}

/** The part of Vite's server that is used here. Vite itself is not a dependency of varde. */
export interface LiveServer {
  watcher: {
    add: (paths: string[]) => unknown;
    on: (event: "all", listener: (event: string, path: string) => void) => unknown;
  };
  environments: { client: { hot: HotChannel } };
}
interface HotChannel {
  send: ((event: string, data: unknown) => void) & ((payload: { type: "full-reload" }) => void);
  on: (event: string, listener: (data: unknown, client: { send: (event: string, data: unknown) => void }) => void) => void;
}

export class Live {
  readonly #run: Run;
  readonly #reader: Reader;
  readonly #log: Log;
  readonly #latest: Latest<Reading>;
  readonly #patterns: ReturnType<typeof patternPlaces>;
  readonly #config: { path: string; text: string | null };
  /** Files besides those that the patterns name. */
  readonly #inputs = new Set<string>();
  /** Files that guides show. The model does not depend on them. */
  readonly #examples = new Set<string>();
  #reloads = 0;
  #reloading: ReturnType<typeof setTimeout> | undefined;
  readonly #notices: { code: Notice | null; config: Notice | null } = { code: null, config: null };
  #server: LiveServer | null = null;
  #refresh: () => Promise<void> = () => Promise.resolve();
  /** What has been dealt with last: a reading, or an error. Two may have waited for it. */
  #handled: unknown = null;
  #shown: string | null = null;
  #isWaiting = false;
  #isClosed = false;

  constructor(run: Run, reader: Reader, log: Log) {
    this.#run = run;
    this.#reader = reader;
    this.#log = log;
    this.#latest = new Latest(() => reader.read({ options: run.options, root: run.root }), DELAY);
    this.#patterns = patternPlaces([...run.options.headers, ...run.options.docs], run.root);
    const { compileCommands } = run.options.compile;
    if (compileCommands !== undefined) this.#inputs.add(resolve(run.root, compileCommands));
    const path = join(run.root, CONFIG_FILE);
    this.#config = { path, text: textOf(path) };
  }

  /**
   * Watches the files with this server, and shows notices on its pages. Vite makes new servers when it restarts.
   *
   * @param refresh Makes Astro call the loader, which then stores what `run.loaded` is.
   */
  attach(server: LiveServer, refresh: () => Promise<void>): void {
    this.#server = server;
    this.#refresh = refresh;
    server.watcher.add([...this.#patterns.places, ...this.#inputs, ...this.#examples]);
    server.watcher.on("all", (event, path) => {
      if (this.#server !== server || this.#isClosed) return;
      if (path === this.#config.path) this.#checkConfig();
      // The files in a folder have events of their own.
      else if (!event.endsWith("Dir")) {
        if (this.#patterns.matches(path) || this.#inputs.has(path)) this.#changed();
        if (this.#examples.has(path)) this.#reload();
      }
    });
    const { hot } = server.environments.client;
    // Also the reloads that Astro and Vite ask for: after a guide has changed, there are two, half a second apart.
    const send = hot.send.bind(hot) as (...message: unknown[]) => void;
    hot.send = (...message: unknown[]): void => {
      if ((message[0] as { type?: string }).type === "full-reload") this.#reloads++;
      send(...message);
    };
    // Pages ask when they are connected.
    hot.on("varde:hello", (_, client) => {
      client.send("varde:notices", this.notices);
      client.send("varde:reloads", this.#reloads);
    });
  }

  /**
   * How often the open pages were told to reload. A page has this number from when it was made, and gets it again when
   * it is connected: if they differ, it has missed a reload in between.
   */
  get reloads(): number {
    return this.#reloads;
  }

  get notices(): Notice[] {
    return [this.#notices.config, this.#notices.code].filter((notice) => notice !== null);
  }

  /**
   * Reloads the pages when one of these files changes.
   *
   * @param paths Absolute. Those that don't exist count too, as they may be made later.
   */
  watchExamples(paths: readonly string[]): void {
    const added = paths.filter((path) => !this.#examples.has(path));
    for (const path of added) this.#examples.add(path);
    if (added.length > 0) this.#server?.watcher.add(added);
  }

  close(): void {
    this.#isClosed = true;
    clearTimeout(this.#reloading);
    this.#reader.close();
  }

  /** Reads the files as they are now. True when the pages have to change. Throws, after reporting it, when that fails. */
  async update(): Promise<boolean> {
    const started = performance.now();
    let reading: Reading;
    try {
      reading = await this.#latest.latest();
    } catch (error) {
      if (this.#handled !== error && !this.#isClosed) {
        const message = error instanceof Error ? error.message : String(error);
        this.#log.error(`The headers can't be read, so the C++ pages stay as they are: ${message}`);
        this.#notify("code", { title: "The headers can't be read. The C++ pages stay as they were.", lines: [message] });
      }
      this.#handled = error;
      throw error;
    }
    if (this.#handled === reading) return false;
    this.#handled = reading;
    return this.#take(reading, performance.now() - started);
  }

  #take({ json, inputs }: Reading, duration: number): boolean {
    const added = inputs.filter((path) => !this.#inputs.has(path) && !this.#patterns.matches(path));
    for (const path of added) this.#inputs.add(path);
    if (added.length > 0) this.#server?.watcher.add(added);

    const { options, loaded: before } = this.#run;
    const isSame = json === this.#shown;
    const loaded = JSON.parse(json) as Loaded;
    const { problems, pages, files } = loaded.model;
    const errors = before && !isSame ? newProblems(before.model.problems.filter(isIncomplete), problems.filter(isIncomplete)) : [];
    if (errors.length > 0) {
      const lines = errors.slice(0, SHOWN).map((error) => formatProblem({ ...error, suggestion: null }));
      if (errors.length > SHOWN) lines.push(`and ${errors.length - SHOWN} more`);
      this.#log.error(`The code has new errors, so the C++ pages stay as they are:\n${lines.join("\n")}`);
      this.#notify("code", { title: "The C++ code has errors. The pages show it as it was before them.", lines });
      return false;
    }
    this.#notify("code", null);
    this.#log.info(`Read ${Object.keys(pages).length} pages from ${Object.keys(files).length} headers in ${(duration / 1000).toFixed(1)} s`);
    if (isSame) return false;
    this.#shown = json;
    showModel(this.#run, loaded);
    // Not again with every save what is known already.
    logProblems(before ? newProblems(before.model.problems, problems) : this.#run.problems.all(), options.strict, isCI(process.env), this.#log);
    return true;
  }

  #changed(): void {
    this.#latest.changed();
    // A reading that has not finished starts again by itself.
    if (this.#isWaiting) return;
    this.#isWaiting = true;
    void this.update()
      .finally(() => (this.#isWaiting = false))
      // Errors have been reported there.
      .catch(() => false)
      .then((isNew) => (isNew && !this.#isClosed ? this.#refresh() : undefined))
      .catch((error: unknown) => this.#log.error(`The C++ pages can't be updated: ${String(error)}`));
  }

  /** Guides read their examples each time that they are shown, so there is nothing to store. */
  #reload(): void {
    clearTimeout(this.#reloading);
    this.#reloading = setTimeout(() => this.#server?.environments.client.hot.send({ type: "full-reload" }), DELAY);
  }

  /** Node loads a module once, so even Astro's own restart gives the old options. */
  #checkConfig(): void {
    const isOld = textOf(this.#config.path) !== this.#config.text;
    if (isOld === (this.#notices.config !== null)) return;
    const title = `${CONFIG_FILE} has changed. Stop the development server and start it again to use it.`;
    if (isOld) this.#log.warn(title);
    this.#notify("config", isOld ? { title, lines: [] } : null);
  }

  #notify(about: "code" | "config", notice: Notice | null): void {
    if (notice === null && this.#notices[about] === null) return;
    this.#notices[about] = notice;
    this.#server?.environments.client.hot.send("varde:notices", this.notices);
  }
}

/** Whether something is missing in the model because of it: Clang leaves out or guesses what it does not understand. */
const isIncomplete = ({ rule, severity }: Problem): boolean => rule === "clang-error" && severity === "error";

/**
 * Those that are not in `before`, or not as often. Lines don't count, because they change with every edit above.
 */
export function newProblems(before: readonly Problem[], after: readonly Problem[]): Problem[] {
  const keyOf = ({ rule, file, message }: Problem): string => JSON.stringify([rule, file, message]);
  const known = Map.groupBy(before, keyOf);
  return after.filter((problem) => known.get(keyOf(problem))?.pop() === undefined);
}

function textOf(path: string): string | null {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
}
