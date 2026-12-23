/**
 * What the parts of a running site share: the integration, the content loader and the pages.
 *
 * Astro loads them separately, so that each may have its own copy of this module. The state is therefore kept in
 * `globalThis`. Only one site is built at a time.
 */
import type { Problem } from "../core/model.ts";
import type { ResolvedOptions } from "../core/options.ts";
import { formatProblem } from "../core/format.ts";
import { isFailure, isStrict } from "../core/severity.ts";
import type { Guide, GuideSettings } from "./guides/backlinks.ts";
import type { Example, GuideMention } from "./guides/files.ts";
import type { OutsideExample } from "../load/examples.ts";
import type { Live } from "./live.ts";
import type { Loaded } from "./loader.ts";
import type { Ending } from "./urls.ts";

/**
 * Where problems come from. Those of one source are replaced together when it is read again. For the hand-written
 * pages that is each page, by its address.
 */
export type ProblemSource = "setup" | "model" | "pages" | `guide ${string}` | "check";

/** The one place that collects problems, whatever finds them. */
export class Problems {
  readonly #lists = new Map<ProblemSource, Map<string, Problem>>();
  /** In a worker: tells the process that lists them. */
  onChange: ((type: "set" | "add", source: ProblemSource, problems: readonly Problem[]) => void) | null = null;

  /** Replaces what this source has reported. */
  set(source: ProblemSource, problems: readonly Problem[]): void {
    this.#lists.set(source, new Map(problems.map((problem) => [keyOf(problem), problem])));
    this.onChange?.("set", source, problems);
  }

  /**
   * Returns false for a problem that is known already: a summary is also shown on the pages that list it, and the
   * model has tried every formula. The line may differ, as pages only know where the comment starts.
   */
  add(source: ProblemSource, problem: Problem): boolean {
    const isSame = (other: Problem): boolean => other.rule === problem.rule && other.file === problem.file && other.message === problem.message;
    for (const known of this.#lists.values()) for (const other of known.values()) if (isSame(other)) return false;
    const list = this.#lists.get(source) ?? new Map<string, Problem>();
    this.#lists.set(source, list.set(keyOf(problem), problem));
    this.onChange?.("add", source, [problem]);
    return true;
  }

  /** By file and line. Those without a file come first. */
  all(): Problem[] {
    const all = new Map([...this.#lists.values()].flatMap((list) => [...list]));
    return [...all.values()].sort((a, b) => compare(a.file ?? "", b.file ?? "") || a.line - b.line);
  }
}

const keyOf = ({ rule, file, line, message }: Problem): string => JSON.stringify([rule, file, line, message]);
const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

export interface Run {
  options: ResolvedOptions;
  /** Astro's project root, where relative paths in the options start. */
  root: string;
  command: "dev" | "build" | "preview" | "sync";
  problems: Problems;
  /** What the addresses of the pages are made of. `base` is Astro's option. */
  settings: { base: string; route: string; ending: Ending };
  /** What the pages are made from, once it has been read. */
  loaded: Loaded | null;
  /** Follows the files while the development server runs. Null in builds. */
  live: Live | null;
  /** The hand-written pages, as they were when their links to the API were last collected. */
  guides: readonly Guide[];
  guideSettings: GuideSettings | null;
  /** Addresses that need no file: redirects, and pages that a server makes. */
  flexible: readonly RegExp[];
  /** What a guide says about C++. `body` is without front matter, of which `links` has the addresses, and `file` relative to `root`. */
  readGuide: (body: string, file: string, links: readonly string[]) => Promise<GuideMention[]>;
  /** An example file for `<CppSnippet>`, or why there is none. It is read again each time. */
  readExample: (file: string) => Promise<Example | OutsideExample | null>;
  /** Whether the site has Pagefind, so that the check misses its index. Set by Starlight's pages, which know it. */
  hasSearch?: boolean;
  /** Whether `loaded` is there wherever pages are made. Then the store has no model: Astro makes a module of it, and that takes long to load. */
  isWhole?: boolean;
  /** Set by the pages. Without it, they were made in another process, and nothing that they report arrives. */
  hasRendered?: boolean;
  /** Reads the headers again. In here, so that Vite never sees the code that calls libclang. */
  load: (context: LoadContext) => Promise<void>;
}

/** The part of Astro's `LoaderContext` that varde uses. */
export interface LoadContext {
  store: {
    has: (key: string) => boolean;
    set: (entry: { id: string; data: Record<string, unknown>; digest?: string | number }) => boolean;
  };
  logger: Log;
  generateDigest: (data: string) => string;
  /** What `refreshContent` was called with. */
  refreshContextData?: Record<string, unknown> | undefined;
}

export interface Log {
  info: (message: string) => void;
  warn: (message: string) => void;
  error: (message: string) => void;
}

const KEY = Symbol.for("varde.run");
const shared = globalThis as { [KEY]?: Run };

export function startRun(run: Run): void {
  shared[KEY] = run;
}

/** Why a build stops then. */
export const ELSEWHERE = "The API pages were made in another process, as some adapters and prerenderers do. varde can't check them then, because the problems that they report, and the guides that mention them, are missing. With Cloudflare's adapter, write `cloudflare({ prerenderEnvironment: \"node\" })`";

/** Undefined where the pages are rendered in another process, as with some adapters. */
export const currentRun = (): Run | undefined => shared[KEY];

/**
 * The one place where a new model takes effect: the pages are made from it from now on. Astro stores it right after
 * this, and then reloads the pages that are open.
 */
export function showModel(run: Run, loaded: Loaded): void {
  run.loaded = loaded;
  run.problems.set("model", loaded.model.problems);
}

export { isCI } from "../core/severity.ts";

/** Writes problems to the log. Those that stop a build are errors. */
export function logProblems(problems: readonly Problem[], strict: ResolvedOptions["strict"], ci: boolean, logger: Log): void {
  for (const problem of problems) {
    if (isFailure(problem, isStrict({ strict }, ci))) logger.error(formatProblem(problem));
    else logger.warn(formatProblem(problem));
  }
}
