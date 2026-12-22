/**
 * The trial task of SPEC.md section 10.2: can Claude document a header with the skill, and change only comments?
 *
 *     node test/plugin/trial.ts prepare <header> <new folder>    such as residual_models/van_der_waals.hpp
 *     node test/plugin/trial.ts check <header> <folder>
 *
 * `prepare` makes a project with a copy of the pinned Fugacity in which no header has documentation comments, and with
 * the skill. Give it to a Claude that knows nothing else about Fugacity. `check` then says whether the result passes. A person has
 * to judge the wording.
 */
import { execFileSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, globSync, mkdirSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { openClang } from "../../src/clang/locate.ts";
import { lint } from "../../src/cli/lint.ts";
import { type Comment, scanComments } from "../../src/core/comments/scan.ts";
import { fugacity } from "../support/tools.ts";

const REPO = fileURLToPath(new URL("../../", import.meta.url));

/** Takes the documentation comments out of a header, with the lines that have nothing else. */
export function stripDocs(text: string): string {
  let result = "";
  let from = 0;
  for (const { range } of scanComments("", text).filter(({ kind }) => kind === "doc")) {
    const lineStart = text.lastIndexOf("\n", range.start - 1) + 1;
    const lineEnd = text.indexOf("\n", range.end);
    const end = lineEnd < 0 ? text.length : lineEnd;
    const [before, after] = [text.slice(lineStart, range.start), text.slice(range.end, end)];
    if (before.trim() === "" && after.trim() === "") {
      result += text.slice(from, lineStart);
      from = Math.min(end + 1, text.length);
    } else {
      result += text.slice(from, range.start).replace(/[ \t]+$/, after.trim() === "" ? "" : "$&");
      from = range.end;
    }
  }
  return result + text.slice(from);
}

/**
 * Clang's tokens without comments. A directive ends with its line, so there is a token of our own for that: without it,
 * joining `#define A` and the next line would go unnoticed.
 */
export function codeTokens(text: string): string[] {
  const file = "/varde/trial.hpp";
  const { library, resourceDir } = openClang();
  const bytes = Buffer.from(text);
  return library.parse({ file, args: ["-xc++", "-std=c++23", "-resource-dir", resourceDir], unsaved: { [file]: text } }, (unit) => {
    const result: string[] = [];
    let [end, directive] = [0, false];
    for (const token of unit.tokens({ file, start: 0, end: bytes.length })) {
      const newLine = end === 0 || /(^|[^\\\r])\r?\n/.test(bytes.toString("utf8", end, token.extent.start.offset));
      if (directive && newLine) result.push("end of directive");
      directive = (directive && !newLine) || (newLine && token.text === "#");
      end = token.extent.end.offset;
      if (token.kind !== "comment") result.push(`${token.kind} ${token.text}`);
    }
    return result;
  });
}

const ordinaryComments = (text: string): string[] =>
  scanComments("", text).filter(({ kind }: Comment) => kind === "ordinary").map(({ range }) => text.slice(range.start, range.end));

const isSame = (a: readonly string[], b: readonly string[]): boolean => JSON.stringify(a) === JSON.stringify(b);

/** What was changed besides documentation comments. */
export function otherChanges(before: string, after: string): string[] {
  const [old, now] = [codeTokens(before), codeTokens(after)];
  const at = now.findIndex((token, i) => token !== old[i]);
  const different = at < 0 ? now.length : at;
  return [
    ...(isSame(old, now) ? [] : [`The code changed at token ${different}: ${now[different] ?? "end"} instead of ${old[different] ?? "end"}`]),
    ...(isSame(ordinaryComments(before), ordinaryComments(after)) ? [] : ["Ordinary comments changed"]),
  ];
}

export function prepare(folder: string): void {
  if (existsSync(folder)) throw new Error(`${folder} exists already`);
  mkdirSync(folder, { recursive: true });
  for (const name of ["include", "docs/api-groups.dox"]) cpSync(join(fugacity(), name), join(folder, name), { recursive: true });
  for (const path of globSync("include/**/*.hpp", { cwd: folder })) {
    writeFileSync(join(folder, path), stripDocs(readFileSync(join(folder, path), "utf8")));
  }
  writeFileSync(join(folder, "varde.config.mjs"), CONFIG);
  cpSync(join(REPO, "claude-plugin/skills"), join(folder, ".claude/skills"), { recursive: true });
  // `npx varde` runs this one.
  mkdirSync(join(folder, "node_modules/.bin"), { recursive: true });
  mkdirSync(join(folder, "node_modules/varde"));
  writeFileSync(join(folder, "node_modules/varde/package.json"), '{ "name": "varde", "type": "module", "bin": { "varde": "./cli.js" } }');
  const program = join(folder, "node_modules/varde/cli.js");
  writeFileSync(program, `#!/usr/bin/env node\nawait import(${JSON.stringify(join(REPO, "src/cli/main.ts"))});\n`);
  chmodSync(program, 0o755);
  symlinkSync("../varde/cli.js", join(folder, "node_modules/.bin/varde"));
  writeFileSync(join(folder, ".gitignore"), "node_modules/\n.claude/\n");
  const git = (...args: string[]): unknown => execFileSync("git", ["-C", folder, "-c", "user.name=trial", "-c", "user.email=trial@example.org", ...args]);
  git("init", "--quiet");
  git("add", ".");
  git("commit", "--quiet", "--message", "Headers without documentation");
}

const HEADERS = "include/**/*.hpp";
const OPTIONS = {
  headers: [HEADERS], docs: ["docs/api-groups.dox"], namespaces: ["fugacity"],
  compile: { includes: ["include"], defines: ["FUGACITY_DOCUMENTATION"] },
};
const CONFIG = `export default ${JSON.stringify(OPTIONS, null, 2)};\n`;

/** What is wrong with the result; empty when it passes. */
export async function check(header: string, folder: string): Promise<string[]> {
  const mistakes: string[] = [];
  const config = join(folder, "varde.config.mjs");
  if (!existsSync(config)) mistakes.push("varde.config.mjs is gone");
  else if (readFileSync(config, "utf8") !== CONFIG) mistakes.push("varde.config.mjs changed");
  const [before, now] = [fugacity(), folder].map((cwd) => globSync(HEADERS, { cwd }).toSorted()) as [string[], string[]];
  mistakes.push(...before.filter((path) => !now.includes(path)).map((path) => `${path} is gone`));
  mistakes.push(...now.filter((path) => !before.includes(path)).map((path) => `${path} is new`));
  for (const path of now.filter((name) => before.includes(name))) {
    const stripped = stripDocs(readFileSync(join(fugacity(), path), "utf8"));
    const written = readFileSync(join(folder, path), "utf8");
    if (path === header) mistakes.push(...otherChanges(stripped, written).map((change) => `${path}: ${change}`));
    else if (written !== stripped) mistakes.push(`${path} changed, but only ${header} should`);
  }
  // With our own options, not those in the folder, and with each rule on.
  writeFileSync(join(folder, "strict.config.mjs"), `export default ${JSON.stringify({ ...OPTIONS, lint: { undocumented: true } })};\n`);
  const { problems } = await lint({ cwd: folder, config: "strict.config.mjs", files: [header] });
  return [...mistakes, ...problems.map(({ line, column, rule, message }) => `${header}:${line}:${column} ${rule}: ${message}`)];
}

if (process.argv[1] !== undefined && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [command, name = "", folder = ""] = process.argv.slice(2);
  const header = `include/fugacity/${name}`;
  if (folder === "" || (command !== "prepare" && command !== "check") || !existsSync(join(fugacity(), header))) {
    console.error("Usage: node test/plugin/trial.ts prepare|check <header below include/fugacity> <folder>");
    process.exitCode = 2;
  } else if (command === "prepare") {
    prepare(resolve(folder));
    console.log(`Ready: ${join(resolve(folder), header)}`);
  } else {
    const mistakes = await check(header, resolve(folder));
    console.log(mistakes.length === 0 ? "Passed: the linter finds nothing, and only documentation comments changed." : mistakes.join("\n"));
    process.exitCode = mistakes.length === 0 ? 0 : 1;
  }
}
