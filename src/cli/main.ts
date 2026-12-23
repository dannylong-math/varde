#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { largeBanner, smallBanner } from "./banner.ts";
import type { LintOptions } from "./lint.ts";
import { checkNode, formatChecks } from "./node-version.ts";

const HELP = `Usage: varde <command> [options]

Commands:
  doctor           Check Node, libclang, compile settings and config, and print fixes
  lint [files]     Check the documentation comments; with files, report only what is in those
  dump             Print everything that varde knows about the headers, as JSON

Options:
  --config <file>  Config file; varde.config.mjs in the current folder by default
  --json           Print the result of lint as JSON
  --help           Show this text
  --version        Show the version
`;

function readVersion(): string {
  // The same relative path from `src/cli` and `dist/cli`.
  const manifest = readFileSync(new URL("../../package.json", import.meta.url), "utf8");
  return (JSON.parse(manifest) as { version: string }).version;
}

/** Runs a command and returns the exit code: 0 for success, 1 for problems found, 2 for wrong use. */
async function main(argv: string[]): Promise<number> {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: { config: { type: "string" }, json: { type: "boolean" }, help: { type: "boolean" }, version: { type: "boolean" } },
    });
  } catch (error) {
    console.error(`${(error as Error).message}\n\n${HELP}`);
    return 2;
  }
  const { values, positionals } = parsed;
  if (values.help) {
    console.log(largeBanner(process.stdout, process.env, readVersion) + HELP);
    return 0;
  }
  if (values.version) {
    console.log(readVersion());
    return 0;
  }
  const [command, ...files] = positionals;
  if ((command !== "doctor" && command !== "dump" && command !== "lint") || (files.length > 0 && command !== "lint")) {
    console.error(command === undefined ? largeBanner(process.stderr, process.env, readVersion) + HELP : `Unknown command: ${positionals.join(" ")}\n\n${HELP}`);
    return 2;
  }
  if (values.json && command !== "lint") {
    console.error(`--json is only for lint\n\n${HELP}`);
    return 2;
  }
  // The results of the others are for programs.
  if (command === "doctor" || (command === "lint" && !values.json)) {
    process.stdout.write(smallBanner(process.stdout, process.env, readVersion, command));
  }
  const node = checkNode(process.versions.node);
  if (node.status === "failed") {
    // Not on standard output, where the others write their result.
    (command === "doctor" ? console.log : console.error)(formatChecks([node]));
    return 1;
  }
  // Only now: an old Node cannot load these.
  if (command !== "doctor") {
    // What a config file prints must not get into the result.
    const print = console.log;
    console.log = console.info = console.debug = console.error;
    const { explain } = await import("./explain.ts");
    const options = { cwd: process.cwd(), config: values.config };
    try {
      if (command === "lint") return await printLint({ ...options, files }, { json: values.json ?? false, print });
      const { dump } = await import("./dump.ts");
      print(await dump(options));
      return 0;
    } catch (error) {
      const message = explain(error);
      if (message === null) throw error;
      console.error(message);
      return 1;
    }
  }
  const { doctor } = await import("./doctor.ts");
  const checks = await doctor({ cwd: process.cwd(), config: values.config });
  console.log(formatChecks(checks));
  return checks.some((check) => check.status === "failed") ? 1 : 0;
}

async function printLint(options: LintOptions, { json, print }: { json: boolean; print: (text: string) => void }): Promise<number> {
  const { lint, formatReport } = await import("./lint.ts");
  const report = await lint(options);
  print(json ? JSON.stringify(report, null, 2) : formatReport(report));
  for (const file of report.unknownFiles) console.error(`${file} is not among the \`headers\` and \`docs\` of the config`);
  if (report.failed) return 1;
  return report.unknownFiles.length > 0 ? 2 : 0;
}

process.exitCode = await main(process.argv.slice(2));
