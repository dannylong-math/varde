/** Runs the hook of the Claude Code plugin the way Claude Code does, in projects in a temporary folder. */
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { VardeOptions } from "../../src/core/options.ts";

const PLUGIN = fileURLToPath(new URL("../../claude-plugin/", import.meta.url));
const MAIN = fileURLToPath(new URL("../../src/cli/main.ts", import.meta.url));
const BAD = "namespace shop {\n/// Sells.\n/// @parm x\nvoid sell();\n}\n";
const GOOD = "namespace shop {\n/// Sells.\nvoid sell();\n}\n";

let root: string;
beforeEach(() => {
  // Not the best of names, on purpose.
  root = mkdtempSync(join(tmpdir(), "varde hook $(x) "));
  write("repo/.git", "");
  write("repo/include/shop.hpp", BAD);
  configure("repo/docs/site");
  install(`await import(${JSON.stringify(pathToFileURL(MAIN).href)});`);
});
afterEach(() => rmSync(root, { recursive: true }));

function write(path: string, text: string): string {
  const file = join(root, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
  return file;
}

function configure(folder: string, options: Partial<VardeOptions> = {}): void {
  write(`${folder}/varde.config.mjs`, `export default ${JSON.stringify({ headers: ["../../include/**/*.hpp"], namespaces: ["shop"], ...options })};`);
}

/** Puts a program in the place where npm puts varde. */
function install(program: string): void {
  write("repo/node_modules/varde/package.json", '{ "type": "module", "bin": { "varde": "./cli.js" } }');
  write("repo/node_modules/varde/cli.js", program);
}

interface HookFile {
  hooks: { PostToolUse: [{ matcher: string; hooks: [{ command: string; args: string[]; timeout: number }] }] };
}
const [{ matcher, hooks: [hook] }] = (JSON.parse(readFileSync(`${PLUGIN}hooks/hooks.json`, "utf8")) as HookFile).hooks.PostToolUse;

interface Result {
  context: string | undefined;
  user: string | undefined;
}

function edit(file: string, input: unknown = { tool_name: "Edit", cwd: join(root, "repo"), tool_input: { file_path: file } }, project = join(root, "repo")): Result {
  const args = hook.args.map((arg) => arg.replace("${CLAUDE_PLUGIN_ROOT}/", PLUGIN));
  const { status, stdout, stderr } = spawnSync(hook.command, args, {
    encoding: "utf8", input: typeof input === "string" ? input : JSON.stringify(input),
    env: { ...process.env, NODE_NO_WARNINGS: "1", CLAUDE_PROJECT_DIR: project },
  });
  // Never an error, because that is shown as one.
  expect([status, stderr]).toEqual([0, ""]);
  if (stdout === "") return { context: undefined, user: undefined };
  const { systemMessage, hookSpecificOutput } = JSON.parse(stdout) as {
    systemMessage?: string; hookSpecificOutput: { hookEventName: string; additionalContext: string };
  };
  expect(hookSpecificOutput.hookEventName).toBe("PostToolUse");
  return { context: hookSpecificOutput.additionalContext, user: systemMessage };
}
const nothing: Result = { context: undefined, user: undefined };

it("runs after the two tools that change files", () => {
  expect(["Edit", "Write", "Read"].map((tool) => new RegExp(`^(?:${matcher})$`).test(tool))).toEqual([true, true, false]);
});

it("tells Claude what is wrong in the header, and nothing about others", () => {
  write("repo/include/other.hpp", "namespace shop {\n/// @frob\nvoid buy();\n}\n");
  const { context, user } = edit(join(root, "repo/include/shop.hpp"));
  expect(context?.split("\n").slice(0, 2)).toEqual([
    "varde lint found a problem in include/shop.hpp:", "- 3:5 unknown-command: Unknown command @parm. Write @param",
  ]);
  expect(context).not.toContain("frob");
  expect(user).toBeUndefined();
});

it("says nothing when the header is fine", () => {
  expect(edit(write("repo/include/shop.hpp", GOOD))).toEqual(nothing);
});

it("mentions errors in other headers, because they can make the result wrong", () => {
  write("repo/include/other.hpp", "namespace shop {\nMissing a;\nMissing b;\n}\n");
  const text = "errors in other headers or in the options, which can make its result for include/shop.hpp wrong. Run varde lint without file names to see them.";
  expect(edit(join(root, "repo/include/shop.hpp")).context).toMatch(new RegExp(`^varde lint found a problem[^]*\nvarde lint found 2 ${text.replaceAll(".", "\\.")}$`));
  expect(edit(write("repo/include/shop.hpp", GOOD))).toEqual({ context: `varde lint found 2 ${text}`, user: undefined });
});

it("says nothing about files that are not documented headers", () => {
  expect(edit(write("repo/tests/helper.hpp", BAD))).toEqual(nothing);
  install("process.exit(3);");
  // The program is not even started.
  expect(edit(write("repo/include/shop.cpp", BAD))).toEqual(nothing);
  expect(edit("", { tool_name: "Edit", cwd: root, tool_input: {} })).toEqual(nothing);
});

it("does nothing in a project without a config", () => {
  rmSync(join(root, "repo/docs"), { recursive: true });
  install("process.exit(3);");
  // This one belongs to another project.
  configure("site");
  expect(edit(join(root, "repo/include/shop.hpp"))).toEqual(nothing);
});

it("finds the config next to the header, and without a repository", () => {
  rmSync(join(root, "repo/docs"), { recursive: true });
  rmSync(join(root, "repo/.git"));
  configure("repo/site", { headers: ["../include/*.hpp"] });
  expect(edit(join(root, "repo/include/shop.hpp")).context).toContain("@parm");
});

it("takes the config that knows the header when there are several", () => {
  configure("repo/include", { headers: ["none.hpp"] });
  expect(edit(join(root, "repo/include/shop.hpp")).context).toContain("@parm");
});

it.each(["-rf $(touch pwned) `x`.hpp", "--help.hpp", "a;b 'c' \"d\" & %PATH%.hpp", "é\n漢.hpp"])("can handle a file called %j", (name) => {
  const file = write(`repo/include/${name}`, BAD);
  const { context } = edit(file);
  expect(context).toContain(`in include/${basename(file)}:`);
  expect(context).toContain("- 3:5 unknown-command");
});

it("shows only the first of many problems", () => {
  const { context } = edit(write("repo/include/shop.hpp", `namespace shop {\n${"/// @parm x\n".repeat(30)}void sell();\n}\n`));
  expect(context?.match(/^- \d/gm)).toHaveLength(20);
  expect(context).toContain("- and 10 more.");
});

it("keeps its message short enough to be shown", () => {
  const { context } = edit(write("repo/include/shop.hpp", `namespace shop {\n${`/// @${"x".repeat(4_000)}\n`.repeat(5)}void sell();\n}\n`));
  expect(context?.length).toBeLessThan(10_000);
  expect(context).toContain("more. Run varde lint");
});

it("goes on to the next config when one doesn't work", () => {
  // Comes first.
  write("repo/demo/varde.config.mjs", "throw new Error('Not this one');");
  expect(edit(join(root, "repo/include/shop.hpp"))).toMatchObject({ context: expect.stringContaining("@parm") as string, user: undefined });
  configure("repo/docs/site", { headers: ["none.hpp"] });
  expect(edit(join(root, "repo/include/shop.hpp")).user).toContain("Not this one");
});

it("is not confused by what the config prints", () => {
  const options = { headers: ["../../include/*.hpp"], namespaces: ["shop"] };
  write("repo/docs/site/varde.config.mjs", `console.log("loading");\nexport default ${JSON.stringify(options)};`);
  expect(edit(join(root, "repo/include/shop.hpp"))).toMatchObject({ context: expect.stringContaining("@parm") as string, user: undefined });
});

it("runs nothing outside the project", () => {
  write("other/varde.config.mjs", "throw new Error('Run');");
  expect(edit(write("other/shop.hpp", BAD))).toEqual(nothing);
});

describe("another repository inside the project", () => {
  // Such as a copy of somebody's library, which the user need not trust.
  it.each<[string, string]>([["a copy", ""], ["a submodule", "gitdir: ../.git/modules/lib"]])("is not run when it is %s, and Claude hears why", (_, git) => {
    if (git !== "") rmSync(join(root, "repo/.git"));
    if (git !== "") mkdirSync(join(root, "repo/.git/modules/lib"), { recursive: true });
    write("repo/lib/.git", git);
    const mark = join(root, "ran");
    write("repo/lib/varde.config.mjs", `import { writeFileSync } from "node:fs"; writeFileSync(${JSON.stringify(mark)}, "");`);
    // Also when Claude went there with cd.
    for (const cwd of ["repo", "repo/lib"]) {
      const { context } = edit("", { tool_name: "Edit", cwd: join(root, cwd), tool_input: { file_path: write("repo/lib/include/shop.hpp", BAD) } });
      expect(context).toContain("another repository");
      expect(existsSync(mark)).toBe(false);
    }
  });

  it("is nothing to talk about without a config", () => {
    write("repo/lib/.git", "");
    expect(edit(write("repo/lib/shop.hpp", BAD))).toEqual(nothing);
  });
});

describe("a worktree of the project", () => {
  const git = (...args: string[]): unknown =>
    execFileSync("git", ["-C", join(root, "repo"), "-c", "user.name=t", "-c", "user.email=t@example.org", ...args], { stdio: "pipe" });

  it.each(["repo/.claude/worktrees/one", "elsewhere"])("is checked with its own config, in %s", (place) => {
    rmSync(join(root, "repo/.git"));
    git("init", "--quiet");
    git("add", ".");
    git("commit", "--quiet", "--message", "All");
    git("worktree", "add", "--quiet", join(root, place));
    const file = join(root, place, "include/shop.hpp");
    // Wherever Claude went with cd.
    for (const cwd of ["repo", place, `${place}/docs`]) {
      const { context } = edit("", { tool_name: "Edit", cwd: join(root, cwd), tool_input: { file_path: file } });
      expect(context, cwd).toContain("- 3:5 unknown-command");
    }
  });
});

it("still finds the config after cd to a folder of the project", () => {
  rmSync(join(root, "repo/.git"));
  for (const cwd of ["repo/include", "repo/docs"]) {
    const { context } = edit("", { tool_name: "Edit", cwd: join(root, cwd), tool_input: { file_path: join(root, "repo/include/shop.hpp") } });
    expect(context, cwd).toContain("in include/shop.hpp:");
  }
});

it("follows links to the project", () => {
  rmSync(join(root, "repo/.git"));
  symlinkSync(join(root, "repo"), join(root, "link"));
  const input = { tool_name: "Edit", cwd: join(root, "link"), tool_input: { file_path: join(root, "repo/include/shop.hpp") } };
  expect(edit("", input, join(root, "link")).context).toContain("in include/shop.hpp:");
});

describe("a failure of its own", () => {
  it.each<[string, () => void, string]>([
    ["varde is not installed", () => rmSync(join(root, "repo/node_modules"), { recursive: true }), "is not installed for"],
    ["varde is not built", () => rmSync(join(root, "repo/node_modules/varde/cli.js")), "needs `bun run build`"],
    ["the config is wrong", () => configure("repo/docs/site", { namespaces: [] }), "Invalid varde options"],
    ["varde crashes", () => install("throw new TypeError('Oops');"), "Oops"],
    ["varde says nothing", () => install("process.kill(process.pid);"), "stopped without a result"],
    ["varde prints something else", () => install("console.log('Hello');"), "something else than a report: Hello"],
    ["the report has another form", () => install("console.log('{\"version\": 2}');"), "Update both"],
  ])("says so when %s", (_, breakIt, reason) => {
    breakIt();
    const { context, user } = edit(join(root, "repo/include/shop.hpp"));
    expect(user).toContain("could not check the documentation comments");
    expect(user).toContain(reason);
    expect(context).toContain(user);
  });
});

it("says so when it does not understand its input", () => {
  expect(edit("", "nonsense").user).toContain("could not check");
});
