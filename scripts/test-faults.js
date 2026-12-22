// Tests the tests: SPEC.md section 11.6. Puts the faults of `test/faults.js` into a temporary copy of the repo, one
// at a time, and requires that the test meant for it fails, whatever else does. Needs `bun run fugacity`. Takes about 10 minutes.
//
// With words as arguments, only the faults whose names contain one of them.
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { FAULTS } from "../test/faults.js";

/** @typedef {import("../test/faults.js").Fault} Fault */

const root = fileURLToPath(new URL("..", import.meta.url));
const copy = mkdtempSync(join(tmpdir(), "varde-faults-"));

/** @param {string[]} args @param {Record<string, string>} env */
const node = (args, env = {}) =>
  spawnSync(process.execPath, args, { cwd: copy, encoding: "utf8", env: { ...process.env, ...env }, maxBuffer: 2 ** 28 });

function makeCopy() {
  const files = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { cwd: root, encoding: "utf8" });
  for (const file of files.split("\0").filter((path) => path !== "" && existsSync(join(root, path)))) {
    mkdirSync(dirname(join(copy, file)), { recursive: true });
    cpSync(join(root, file), join(copy, file));
  }
  // Vite, Vitest and Astro write into these folders, so links to them would change the working tree.
  for (const path of ["node_modules", "playground/node_modules"]) cpSync(join(root, path), join(copy, path), { recursive: true, verbatimSymlinks: true });
  // The tests only read Fugacity.
  symlinkSync(realpathSync(join(root, ".cache")), join(copy, ".cache"));
}

/** For `-t`, which has ` > ` between the parts of a name. In a report, that is a space. */
const patternOf = (/** @type {string} */ name) => name.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&").replaceAll(" ", "(?: >)? ");

/**
 * The names of the tests that fail.
 * @param {string} [name] Runs only tests with this in their full name.
 */
function vitest(name) {
  const report = join(copy, "report.json");
  rmSync(report, { force: true });
  const { stdout, stderr } = node(["node_modules/vitest/vitest.mjs", "run", "--reporter=json", `--outputFile=${report}`, ...(name === undefined ? [] : ["-t", patternOf(name)])]);
  if (!existsSync(report)) throw new Error(`Vitest did not finish:\n${stdout}\n${stderr}`);
  /** @type {{ success: boolean, testResults: { name: string, message: string, assertionResults: { status: string, fullName: string }[] }[] }} */
  const { success, testResults } = JSON.parse(readFileSync(report, "utf8"));
  const count = testResults.flatMap(({ assertionResults }) => assertionResults).filter(({ status }) => status === "passed" || status === "failed").length;
  if (success && count === 0) throw new Error(`There is no test "${name ?? ""}"`);
  if (success) return [];
  const failed = testResults.flatMap(({ assertionResults }) => assertionResults).filter(({ status }) => status === "failed").map(({ fullName }) => fullName);
  // A file that can't even be loaded says nothing about the tests: then the fault itself is badly written.
  if (failed.length === 0) throw new Error(`No test ran: ${testResults.map(({ name, message }) => `${name}: ${message}`).join("\n")}\n${stdout}\n${stderr}`);
  return failed;
}

/**
 * The same for the tests in a browser. They need a built site, or start a server themselves.
 * @param {NonNullable<Fault["browser"]>} browser
 */
function playwright({ site, tests }) {
  const [kind = "", name = ""] = site?.split("-") ?? [];
  for (const script of site === null ? [] : [["scripts/build.js"], [`scripts/build-${kind}.js`, name]]) {
    const { status, stdout, stderr } = node(script);
    // Then no browser has seen the fault, and it belongs with those of Vitest.
    if (status !== 0) throw new Error(`The build fails: ${/^.*(?:varde found|rror).*$/m.exec(stderr + stdout)?.[0] ?? stderr}`);
  }
  const { status, stdout, stderr } = node(["node_modules/@playwright/test/cli.js", "test", "--max-failures=1", "--reporter=line", `--grep=${tests}`], { VARDE_TEST_SITES: site ?? "none" });
  if (status === 0) return [];
  const failed = /^\s*1\) (.*)$/m.exec(stdout)?.[1];
  if (!failed) throw new Error(`Playwright did not run:\n${stdout}\n${stderr}`);
  return [failed.replaceAll("─", "").trim()];
}

/** @param {Fault} fault */
function put({ file, from, to }) {
  const path = join(copy, file);
  const text = readFileSync(path, "utf8");
  const count = text.split(from).length - 1;
  if (count !== 1) throw new Error(`${file} contains this ${count} times, so test/faults.js needs an update:\n${from}`);
  writeFileSync(path, text.replace(from, () => to));
  return () => writeFileSync(path, text);
}

const words = process.argv.slice(2);
const chosen = FAULTS.filter(({ name }) => words.length === 0 || words.some((word) => name.includes(word)));
if (chosen.length === 0) throw new Error("There is no such fault");
/** @type {string[]} */
const wrong = [];
try {
  makeCopy();
  console.log("Without a fault");
  // Before all else, so that a fault that no longer fits is known at once.
  for (const fault of FAULTS) put(fault)();
  const browsers = [...new Map(chosen.flatMap(({ browser }) => (browser ? [[JSON.stringify(browser), browser]] : []))).values()];
  const before = [...vitest(), ...browsers.flatMap(playwright)];
  if (before.length > 0) throw new Error(`The tests must pass before there is a fault, but this fails: ${before.join(", ")}`);

  for (const fault of chosen) {
    const started = performance.now();
    const undo = put(fault);
    /** @type {string | undefined} */
    let failure;
    try {
      failure = (fault.browser ? playwright(fault.browser) : vitest(fault.noticedBy)).find((name) => name.includes(fault.noticedBy));
      if (failure === undefined) wrong.push(`Not noticed by "${fault.noticedBy}": ${fault.name}`);
    } catch (error) {
      wrong.push(`${fault.name}: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      undo();
    }
    console.log(`${failure === undefined ? "✗" : "✓"} ${fault.name} (${((performance.now() - started) / 1000).toFixed(0)} s)${failure === undefined ? "" : `\n    ${failure}`}`);
  }
} finally {
  rmSync(copy, { recursive: true, force: true });
}
if (wrong.length > 0) {
  console.error(`\n${wrong.join("\n\n")}`);
  process.exitCode = 1;
} else console.log(`\nThe tests noticed all ${chosen.length} faults.`);
