import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeContext, fakeLog } from "../../test/support/fake-store.ts";
import { demoModel } from "../../test/model/index.ts";
import type { Problem } from "../core/model.ts";
import { parseOptions } from "../core/options.ts";
import type { VardeOptions } from "../core/options.ts";
import { Live, newProblems, REFRESH } from "./live.ts";
import type { LiveServer, Notice } from "./live.ts";
import { ENTRY, loadPages } from "./loader.ts";
import type { Loaded } from "./loader.ts";
import type { Reading } from "./reader.ts";
import { Problems } from "./run.ts";
import type { Run } from "./run.ts";
import type { watchFiles } from "./watch.ts";

const problem = (extra: Partial<Problem> = {}): Problem =>
  ({ rule: "clang-error", severity: "error", message: "expected ';'", suggestion: null, file: "a.hpp", line: 3, column: 1, ...extra });
const comment = (message: string, line = 3) => problem({ rule: "param-missing", severity: "warning", message, line });

/** A model that can be recognised, as the reader sends it. */
const reading = (name: string, problems: Problem[] = [], inputs: string[] = []): Reading =>
  ({ json: JSON.stringify({ model: { ...demoModel, problems }, sources: { name } }), inputs });
const nameOf = (loaded: Loaded | null): unknown => loaded?.sources["name"];

/** The development server without Astro: `next` is what the headers give when they are read. */
function start(root = "/site", options: Partial<VardeOptions> = {}) {
  const log = fakeLog();
  const context = fakeContext();
  const next: { answer: Reading | Error; read: number } = { answer: reading("first"), read: 0 };
  const run: Run = {
    options: parseOptions({ headers: ["../lib/**/*.hpp"], docs: ["groups.dox"], namespaces: ["a"], ...options }), root, command: "dev",
    problems: new Problems(), settings: { base: "/", route: "/api", ending: "/" }, loaded: null, live: null, load: vi.fn(),
    guides: [], guideSettings: null, flexible: [], readGuide: vi.fn(), readExample: vi.fn(),
  };
  const close = vi.fn();
  const read = (): Promise<Reading> => {
    next.read++;
    const { answer } = next;
    return new Promise((resolve, reject) => setTimeout(() => (answer instanceof Error ? reject(answer) : resolve(answer)), 1000));
  };
  const watcher = { add: vi.fn(), close: vi.fn() };
  const watch = vi.fn<typeof watchFiles>(() => watcher);
  const live = (run.live = new Live(run, { read, close }, log, watch));
  const change = (path: string): void => watch.mock.calls[0]?.[1](path);
  const sent: Notice[][] = [];
  const attach = () => {
    const reload = vi.fn();
    const send = (event: string | { type: string }, data?: unknown): void => {
      if (typeof event === "string") sent.push(data as Notice[]);
      else reload(event);
    };
    const hot = { send, on: vi.fn() };
    const refresh = vi.fn(async () => {
      await loadPages({ ...context, refreshContextData: REFRESH.context }, run);
      // As Astro does.
      hot.send({ type: "full-reload" });
    });
    live.attach({ environments: { client: { hot } } } satisfies LiveServer, refresh);
    return { hot, reload, refresh };
  };
  const server = attach();
  return {
    log, context, next, run, live, close, sent, attach, watcher, watch, change, ...server,
    /** What a page gets that has just been connected. */
    hello: () => {
      const send = vi.fn();
      (server.hot.on.mock.calls[0]?.[1] as (data: unknown, client: { send: typeof send }) => void)(null, { send });
      return send.mock.calls;
    },
    stored: () => {
      const entry = context.entries.get(ENTRY);
      return entry ? nameOf(JSON.parse(String(entry.data["json"])) as Loaded) : null;
    },
    /** What Astro does when it starts, or when its configuration has changed. */
    sync: async () => {
      const loading = loadPages(context, run);
      const result = loading.then(() => null, (error: unknown) => error);
      await vi.advanceTimersByTimeAsync(1100);
      return result;
    },
    save: async (answer: Reading | Error, path = "/lib/a.hpp") => {
      next.answer = answer;
      change(path);
      await vi.advanceTimersByTimeAsync(1100);
    },
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv("CI", "");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("a change", () => {
  it("is shown after one reading", async () => {
    const site = start();
    await site.sync();
    expect(site.stored()).toBe("first");
    expect(site.hello()).toEqual([["varde:notices", []], ["varde:reloads", 0]]);
    await site.save(reading("second"));
    expect([site.stored(), nameOf(site.run.loaded), site.next.read]).toEqual(["second", "second", 2]);
    // Saved without a change.
    await site.save(reading("second"));
    expect(site.refresh).toHaveBeenCalledTimes(1);
    // For pages that were being loaded at that time.
    expect(site.hello()).toEqual([["varde:notices", []], ["varde:reloads", 1]]);
    await site.save(reading("third"));
    expect(site.stored()).toBe("third");
  });

  it("while the headers are being read makes that result worthless", async () => {
    const site = start();
    await site.sync();
    site.next.answer = reading("old");
    site.change("/lib/a.hpp");
    await vi.advanceTimersByTimeAsync(500);
    site.next.answer = reading("new");
    for (let i = 0; i < 3; i++) site.change("/lib/a.hpp");
    await vi.advanceTimersByTimeAsync(2100);
    expect([site.stored(), site.next.read]).toEqual(["new", 3]);
    expect(site.context.set).toHaveBeenCalledTimes(2);
  });

  it("while the server starts needs no second reading afterwards", async () => {
    const site = start();
    const loading = loadPages(site.context, site.run);
    site.change("/lib/a.hpp");
    site.next.answer = reading("changed");
    await vi.advanceTimersByTimeAsync(2100);
    await loading;
    expect([site.stored(), site.next.read]).toEqual(["changed", 2]);
  });

  it("counts for all files that decide about the pages", async () => {
    const site = start("/site", { compile: { compileCommands: "build/compile_commands.json" } });
    expect(site.watch.mock.calls[0]?.[0].places).toEqual(["/lib", "/site/groups.dox"]);
    expect(site.watcher.add).toHaveBeenCalledWith(["/site/varde.config.mjs", "/site/build/compile_commands.json"], Date.now());
    site.next.answer = reading("first", [], ["/other/config.h"]);
    const started = Date.now();
    await site.sync();
    // Those that have changed since then, while nobody watched them, count too.
    expect(site.watcher.add).toHaveBeenLastCalledWith(["/other/config.h"], started);
    for (const path of ["/lib/a.hpp", "/lib", "/site/groups.dox", "/site/build/compile_commands.json", "/other/config.h"]) {
      const before = site.next.read;
      await site.save(reading("first"), path);
      expect(site.next.read, path).toBe(before + 1);
    }
  });

  it("is seen after a while even when the changes do not stop", async () => {
    const site = start();
    await site.sync();
    for (let i = 1; i <= 20; i++) {
      site.next.answer = reading(`edit ${i}`);
      site.change("/lib/a.hpp");
      await vi.advanceTimersByTimeAsync(500);
    }
    expect(site.refresh.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(site.stored()).toMatch(/^edit \d/);
    await vi.advanceTimersByTimeAsync(3000);
    expect([site.stored(), site.live.notices]).toEqual(["edit 20", []]);
  });

  it("can't always be noticed, which is said once", async () => {
    const site = start();
    await site.sync();
    for (const path of ["a", "b"]) site.watch.mock.calls[0]?.[2](new Error(`ENOSPC: limit reached, watch '${path}'`));
    const notice = { title: "Changes in some files will not be noticed.", lines: ["ENOSPC: limit reached, watch 'a'"] };
    expect([site.sent, site.log.lines.filter((line) => line.startsWith("error"))]).toEqual([[[notice]], [expect.stringContaining("ENOSPC")]]);
    await site.save(reading("second"));
    expect([site.stored(), site.live.notices]).toEqual(["second", [notice]]);
  });

  it("to an example in a guide reloads the pages without reading the headers", async () => {
    const site = start();
    await site.sync();
    site.live.watchExamples(["/site/a.cpp", "/examples/a.cpp"]);
    expect(site.watcher.add).toHaveBeenLastCalledWith(["/site/a.cpp", "/examples/a.cpp"], Date.now());
    // Emptied, and then written.
    site.change("/site/a.cpp");
    await vi.advanceTimersByTimeAsync(20);
    site.change("/site/a.cpp");
    await vi.advanceTimersByTimeAsync(50);
    expect(site.reload).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1000);
    site.change("/examples/a.cpp");
    await vi.advanceTimersByTimeAsync(1000);
    expect(site.hello()).toEqual([["varde:notices", []], ["varde:reloads", 2]]);
    expect(site.live.reloads).toBe(2);
    expect(site.reload.mock.calls).toEqual([[{ type: "full-reload" }], [{ type: "full-reload" }]]);
    expect(site.next.read).toBe(1);

    // One that the headers use as well.
    site.next.answer = reading("first", [], ["/site/a.cpp"]);
    await site.sync();
    site.change("/site/a.cpp");
    await vi.advanceTimersByTimeAsync(1100);
    expect([site.next.read, site.live.reloads]).toEqual([3, 3]);

    const later = site.attach();
    site.change("/site/a.cpp");
    site.live.close();
    await vi.advanceTimersByTimeAsync(1000);
    expect(later.reload).not.toHaveBeenCalled();
  });

  it("to a bibliography is noticed, also when it was missing at the start", () => {
    const site = start("/site", { comments: { bibliography: ["refs.bib"] } });
    expect(site.watcher.add.mock.calls[0]?.[0]).toContain("/site/refs.bib");
  });

  it("to a picture reloads the pages, also when it is as large as before", async () => {
    const site = start();
    const { json } = reading("first");
    site.next.answer = { json: JSON.stringify({ ...JSON.parse(json) as Loaded, images: { "a.png": "/site/a.png" } }), inputs: ["/site/a.png"] };
    await site.sync();
    site.change("/site/a.png");
    await vi.advanceTimersByTimeAsync(1100);
    expect(site.reload.mock.calls).toEqual([[{ type: "full-reload" }]]);
  });

  it("is shown by the new server after Vite has restarted, and by none at the end", async () => {
    const site = start();
    await site.sync();
    const restarted = site.attach();
    expect(site.watch).toHaveBeenCalledTimes(1);
    await site.save(reading("second"));
    expect([site.stored(), site.refresh.mock.calls.length, restarted.refresh.mock.calls.length]).toEqual(["second", 0, 1]);
    // In the middle of a reading.
    site.next.answer = new Error("The process has crashed");
    site.change("/lib/a.hpp");
    await vi.advanceTimersByTimeAsync(500);
    site.live.close();
    await vi.advanceTimersByTimeAsync(1100);
    site.change("/lib/a.hpp");
    await vi.advanceTimersByTimeAsync(1100);
    expect([site.next.read, site.close.mock.calls.length, site.watcher.close.mock.calls.length, site.sent]).toEqual([3, 1, 1, []]);
    expect(site.log.lines.filter((line) => line.startsWith("error"))).toEqual([]);
  });

  it("reports when Astro can't store the result, and goes on", async () => {
    const site = start();
    await site.sync();
    site.refresh.mockRejectedValueOnce(new Error("disk full"));
    await site.save(reading("second"));
    expect(site.log.lines.at(-1)).toMatch(/^error .*disk full/);
    await site.save(reading("third"));
    expect(site.stored()).toBe("third");
  });
});

describe("broken code", () => {
  it("leaves the last good pages, says so, and is forgotten after the next good save", async () => {
    const site = start();
    await site.sync();
    await site.save(reading("broken", [problem()]));
    expect([site.stored(), site.refresh.mock.calls.length]).toEqual(["first", 0]);
    expect(site.log.lines.at(-1)).toMatch(/^error .*stay as they are:\na\.hpp:3: expected ';' \(clang-error\)$/);
    expect(site.sent).toEqual([[{ title: expect.stringContaining("has errors") as string, lines: ["a.hpp:3: expected ';' (clang-error)"] }]]);
    // A page that is opened now has to show it too.
    const client = { send: vi.fn() };
    (site.hot.on.mock.calls[0]?.[1] as (data: unknown, to: typeof client) => void)(null, client);
    expect(client.send).toHaveBeenCalledWith("varde:notices", site.sent[0]);
    // Undone: the pages are right already.
    await site.save(reading("first"));
    expect([site.sent.at(-1), site.refresh.mock.calls.length]).toEqual([[], 0]);
    await site.save(reading("broken", [problem()]));
    await site.save(reading("repaired"));
    expect([site.stored(), site.sent.at(-1)]).toEqual(["repaired", []]);
  });

  it("does not hide the pages when Astro empties its store meanwhile", async () => {
    const site = start();
    await site.sync();
    for (const answer of [reading("broken", [problem()]), new Error("libclang has crashed")]) {
      site.context.entries.clear();
      site.next.answer = answer;
      expect(await site.sync()).toBe(null);
      expect(site.stored()).toBe("first");
    }
  });

  it("may also be unreadable", async () => {
    const site = start();
    await site.sync();
    await site.save(new Error("Cannot parse varde-main.cpp"));
    expect(site.stored()).toBe("first");
    expect(site.log.lines.filter((line) => line.startsWith("error"))).toEqual([expect.stringMatching(/can't be read.*Cannot parse/)]);
    expect(site.sent).toEqual([[{ title: expect.stringContaining("can't be read") as string, lines: ["Cannot parse varde-main.cpp"] }]]);
    await site.save(reading("second"));
    expect([site.stored(), site.sent.at(-1)]).toEqual(["second", []]);
  });

  it("shows only the first of many errors", async () => {
    const site = start();
    await site.sync();
    await site.save(reading("broken", Array.from({ length: 12 }, (_, i) => problem({ line: i + 1 }))));
    expect(site.sent[0]?.[0]?.lines).toHaveLength(6);
    expect(site.sent[0]?.[0]?.lines.at(-1)).toBe("and 7 more");
  });

  it("at the start is shown as well as it can be, and only new errors keep changes back", async () => {
    const site = start();
    const missing = problem({ message: "'x.h' file not found", file: "b.hpp", severity: "error" });
    site.next.answer = reading("incomplete", [missing]);
    await site.sync();
    expect([site.stored(), site.sent]).toEqual(["incomplete", []]);
    // Lines move with every edit.
    await site.save(reading("edited", [{ ...missing, line: 9 }]));
    expect(site.stored()).toBe("edited");
    // The same mistake once more is a new one.
    await site.save(reading("worse", [missing, missing]));
    expect(site.stored()).toBe("edited");
    await site.save(reading("good"));
    await site.save(reading("bad", [missing]));
    expect(site.stored()).toBe("good");
  });

  it("stops the start when there is nothing to show at all", async () => {
    const site = start();
    site.next.answer = new Error("There is no libclang");
    expect(await site.sync()).toEqual(new Error("There is no libclang"));
    // But not when Astro still has the pages of the last session.
    site.context.entries.set(ENTRY, { id: ENTRY, data: { json: reading("yesterday").json } });
    expect(await site.sync()).toBe(null);
    expect(site.stored()).toBe("yesterday");
    await site.save(reading("today"));
    expect(site.stored()).toBe("today");
  });
});

it("lists problems in the comments when they are new, and never keeps pages back for them", async () => {
  const site = start();
  site.next.answer = reading("first", [comment("one")]);
  await site.sync();
  await site.save(reading("second", [comment("one", 7), comment("two")]));
  expect(site.stored()).toBe("second");
  expect(site.log.lines.filter((line) => line.startsWith("warn"))).toEqual(["warn a.hpp:3: one (param-missing)", "warn a.hpp:3: two (param-missing)"]);
  // After it has been corrected, it is new again.
  await site.save(reading("third", [comment("two")]));
  await site.save(reading("fourth", [comment("one"), comment("two")]));
  expect(site.log.lines.filter((line) => line.startsWith("warn"))).toHaveLength(3);
});

it("compares problems by how often they occur", () => {
  const [a, b] = [problem({ line: 1 }), problem({ line: 2 })];
  expect(newProblems([a], [a, b])).toEqual([b]);
  expect(newProblems([a, b], [b])).toEqual([]);
  expect(newProblems([], [a])).toEqual([a]);
  expect(newProblems([a], [problem({ file: "b.hpp" })])).toHaveLength(1);
});

it("says that new options need a restart, until the old ones are back", () => {
  const root = mkdtempSync(join(tmpdir(), "varde-live-"));
  try {
    const path = join(root, "varde.config.mjs");
    writeFileSync(path, "old");
    const site = start(root);
    site.change(path);
    expect(site.sent).toEqual([]);
    writeFileSync(path, "new");
    site.change(path);
    site.change(path);
    expect(site.sent).toEqual([[{ title: expect.stringMatching(/varde\.config\.mjs has changed.*start it again/) as string, lines: [] }]]);
    expect(site.log.lines).toHaveLength(1);
    writeFileSync(path, "old");
    site.change(path);
    expect(site.sent.at(-1)).toEqual([]);
    rmSync(path);
    site.change(path);
    expect(site.sent.at(-1)).toHaveLength(1);
  } finally {
    rmSync(root, { recursive: true });
  }
});

describe("after a restart by Astro", () => {
  it("the good pages and the notice about old options stay, unless the options are new", async () => {
    const root = mkdtempSync(join(tmpdir(), "varde-live-"));
    try {
      const path = join(root, "varde.config.mjs");
      writeFileSync(path, "old");
      const before = start(root);
      await before.sync();
      writeFileSync(path, "new");
      before.change(path);

      const after = start(root);
      after.live.takeOver(before.run);
      expect([before.close.mock.calls.length, nameOf(after.run.loaded)]).toEqual([1, "first"]);
      expect(after.live.notices).toEqual([expect.objectContaining({ title: expect.stringMatching(/^varde\.config\.mjs has changed/) as string })]);
      expect(after.live.reloads).toBeGreaterThan(before.live.reloads);
      writeFileSync(path, "old");
      after.change(path);
      expect(after.live.notices).toEqual([]);

      const other = start(root, { route: "/reference" });
      other.live.takeOver(after.run);
      expect([after.close.mock.calls.length, other.run.loaded]).toEqual([1, null]);
    } finally {
      rmSync(root, { recursive: true });
    }
  });
});

// Bun decides by itself when it collects.
it.skipIf("bun" in process.versions)("keeps no old model in memory", async () => {
  setFlagsFromString("--expose-gc");
  const collect = runInNewContext("gc") as () => void;
  const site = start();
  const models: WeakRef<Loaded>[] = [];
  const remember = (): void => {
    const { loaded } = site.run;
    if (loaded && models.at(-1)?.deref() !== loaded) models.push(new WeakRef(loaded));
  };
  await site.sync();
  remember();
  for (let i = 0; i < 30; i++) {
    await site.save(i % 3 === 0 ? reading(`broken ${i}`, [problem()]) : reading(`model ${i}`));
    remember();
  }
  // A WeakRef holds on until the current task has ended.
  vi.useRealTimers();
  await new Promise((resolve) => setTimeout(resolve, 10));
  collect();
  expect(models).toHaveLength(21);
  expect(models.filter((model) => model.deref() !== undefined).map((model) => nameOf(model.deref() ?? null))).toEqual(["model 29"]);
});
