#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { checkNode, formatChecks } from "./node-version.ts";

const HELP = `Usage: varde <command> [options]

Commands:
  doctor           Check Node, libclang, compile settings and config, and print fixes
  dump             Print everything that varde knows about the headers, as JSON

Options:
  --config <file>  Config file; varde.config.mjs in the current folder by default
  --help           Show this text
  --version        Show the version
`;

/** Runs a command and returns the exit code: 0 for success, 1 for problems found, 2 for wrong use. */
async function main(argv: string[]): Promise<number> {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: { config: { type: "string" }, help: { type: "boolean" }, version: { type: "boolean" } },
    });
  } catch (error) {
    console.error(`${(error as Error).message}\n\n${HELP}`);
    return 2;
  }
  const { values, positionals } = parsed;
  if (values.help) {
    console.log(HELP);
    return 0;
  }
  if (values.version) {
    // The same relative path from `src/cli` and `dist/cli`.
    const manifest = readFileSync(new URL("../../package.json", import.meta.url), "utf8");
    console.log((JSON.parse(manifest) as { version: string }).version);
    return 0;
  }
  const [command] = positionals;
  if (positionals.length !== 1 || (command !== "doctor" && command !== "dump")) {
    console.error(positionals.length === 0 ? HELP : `Unknown command: ${positionals.join(" ")}\n\n${HELP}`);
    return 2;
  }
  const node = checkNode(process.versions.node);
  if (node.status === "failed") {
    // Not on standard output, where `dump` writes JSON.
    (command === "dump" ? console.error : console.log)(formatChecks([node]));
    return 1;
  }
  // Only now: an old Node cannot load these.
  if (command === "dump") {
    const { dump, explain } = await import("./dump.ts");
    try {
      console.log(await dump({ cwd: process.cwd(), config: values.config }));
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

process.exitCode = await main(process.argv.slice(2));
