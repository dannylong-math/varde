import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeContext, fakeLog } from "../../test/support/fake-store.ts";
import { demoModel } from "../../test/model/index.ts";
import type { Problem, RuleName } from "../core/model.ts";
import { parseOptions } from "../core/options.ts";
import { cppLoader } from "./collection.ts";
import { ENTRY, loadPages } from "./loader.ts";
import { finishBuild } from "./report.ts";
import { currentRun, isCI, Problems, startRun } from "./run.ts";
import type { Run } from "./run.ts";

const problem = (rule: RuleName, extra: Partial<Problem> = {}): Problem =>
  ({ rule, severity: "warning", message: `About ${rule}`, suggestion: null, file: "a.hpp", line: 3, column: 1, ...extra });
const runWith = (command: Run["command"], strict: "ci" | "always" | "never" = "ci"): Run => ({
  options: parseOptions({ headers: ["a.hpp"], namespaces: ["a"], strict }), root: "/", command, problems: new Problems(),
  settings: { base: "/", route: "/api", ending: "/" }, loaded: null, load: vi.fn(),
  guides: [], guideSettings: null, flexible: [], readGuide: vi.fn(), readExample: vi.fn(),
});
const read = () => ({ model: { ...demoModel, suppressed: [{ id: "s", qualifiedName: "a::secret_", kind: "field" as const, rule: "private" as const }], problems: [problem("param-missing")] }, sources: {} });
const fail = () => {
  throw new Error("a.hpp:3: expected ';'");
};
beforeEach(() => void vi.stubEnv("CI", ""));
afterEach(() => void vi.unstubAllEnvs());

describe("the loader", () => {
  it("stores what the pages need as text, and hands on the problems", () => {
    const context = fakeContext();
    const run = runWith("dev");
    loadPages(context, run, read);
    const { model, sources } = read();
    // Astro puts the store into the files of a server. Names that are hidden have no business there.
    expect(JSON.parse(String(context.entries.get(ENTRY)?.data["json"]))).toEqual(JSON.parse(JSON.stringify({ model: { ...model, suppressed: [], problems: [] }, sources })));
    expect(run.loaded?.model.suppressed).toHaveLength(1);
    expect(run.loaded?.model.pages).toBe(demoModel.pages);
    expect(run.problems.all()).toEqual([problem("param-missing")]);
    expect(context.logger.lines).toEqual(["warn a.hpp:3: About param-missing (param-missing)", expect.stringMatching(/^info Read \d+ pages/)]);
  });

  it("keeps the old pages in the development server when reading fails halfway", () => {
    const context = fakeContext();
    loadPages(context, runWith("dev"), read);
    const before = context.entries.get(ENTRY);
    loadPages(context, runWith("dev"), fail);
    expect(context.entries.get(ENTRY)).toBe(before);
    expect(context.set).toHaveBeenCalledTimes(1);
    expect(context.logger.lines.at(-1)).toMatch(/^error .*still the old ones.*expected ';'/);
  });

  it("stops a build when reading fails, although Astro still has the pages of the last one", () => {
    const context = fakeContext();
    loadPages(context, runWith("build"), read);
    // The problems come at the end of a build.
    expect(context.logger.lines).toHaveLength(1);
    expect(() => loadPages(context, runWith("build"), fail)).toThrow("expected ';'");
    expect(() => loadPages(fakeContext(), runWith("dev"), fail)).toThrow("expected ';'");
  });

  it("is started by the collection of the site, which needs the integration", async () => {
    const { load, name } = cppLoader();
    expect(name).toBe("varde");
    const context = fakeContext();
    vi.stubGlobal(Symbol.for("varde.run"), undefined);
    await expect(load(context)).rejects.toThrow(/add cppDocs/);
    const run = runWith("dev");
    startRun(run);
    expect(currentRun()).toBe(run);
    await load(context);
    expect(run.load).toHaveBeenCalledWith(context);
  });
});

describe("problems", () => {
  it("are listed once, by file and line, whoever finds them", () => {
    const problems = new Problems();
    problems.set("model", [problem("math-invalid", { line: 9 }), problem("unresolved-link", { line: 2 })]);
    problems.set("setup", [problem("low-contrast", { file: null, line: 0 })]);
    // The page knows only where the comment starts.
    expect(problems.add("pages", problem("math-invalid", { line: 5 }))).toBe(false);
    expect(problems.add("pages", problem("unresolved-link", { message: "Another" }))).toBe(true);
    expect(problems.add("pages", problem("unresolved-link", { message: "Another" }))).toBe(false);
    expect(problems.all().map(({ rule, line }) => `${rule} ${line}`)).toEqual(["low-contrast 0", "unresolved-link 2", "unresolved-link 3", "math-invalid 9"]);
    problems.set("model", []);
    expect(problems.all()).toHaveLength(2);
  });

  it("stop a build in CI with a message that has all of them, after a list of the others", () => {
    const run = runWith("build");
    run.problems.set("model", [problem("unresolved-link"), problem("math-invalid", { file: "b.hpp" }), problem("unhandled-declaration")]);
    const log = fakeLog();
    expect(() => finishBuild(run, true, log)).toThrow("varde found 2 problems:\na.hpp:3: About unresolved-link (unresolved-link)\nb.hpp:3: About math-invalid (math-invalid)");
    expect(log.lines).toEqual(["warn a.hpp:3: About unhandled-declaration (unhandled-declaration)"]);
    const local = fakeLog();
    finishBuild(run, false, local);
    expect(local.lines).toHaveLength(3);
    run.problems.set("check", [problem("invariant", { severity: "error" })]);
    expect(() => finishBuild(run, false, log)).toThrow(/found 1 problem:[^]*mistakes in varde/);
  });

  it("know what CI is", () => {
    expect([{}, { CI: "" }, { CI: "false" }, { CI: "0" }].map(isCI)).toEqual([false, false, false, false]);
    expect([{ CI: "true" }, { CI: "1" }].map(isCI)).toEqual([true, true]);
  });
});
