/** Builds models from C++ in a string. */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { readProgram } from "../../src/clang/read.ts";
import { buildModel } from "../../src/core/build/build.ts";
import type { Model } from "../../src/core/model.ts";
import { parseOptions, type ResolvedOptions, type VardeOptions } from "../../src/core/options.ts";
import type { RawProgram } from "../../src/core/raw.ts";
import { compactModel } from "./compact-model.ts";

/** Headers by path, or the text of `a.hpp`. */
export type Source = string | Readonly<Record<string, string>>;

export function readSource(source: Source, changes: Partial<VardeOptions> = {}): { program: RawProgram; options: ResolvedOptions } {
  const files = typeof source === "string" ? { "a.hpp": source } : source;
  const root = mkdtempSync(join(tmpdir(), "varde-model-"));
  try {
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), text);
    }
    const options = parseOptions({ headers: ["**/*.hpp"], namespaces: ["f"], compile: { includes: ["."] }, ...changes });
    return { program: readProgram(options, root), options };
  } finally {
    rmSync(root, { recursive: true });
  }
}

export function modelOf(source: Source, changes: Partial<VardeOptions> = {}): Model {
  const { program, options } = readSource(source, changes);
  return buildModel(program, options);
}

/** Lines of the compact form that match, without indentation. */
export const lines = (model: Model, pattern: RegExp): string[] =>
  compactModel(model).split("\n").map((line) => line.trim()).filter((line) => pattern.test(line));

/** `rule file:line message` for each problem. */
export const problems = (model: Model): string[] =>
  model.problems.map(({ rule, file, line, message }) => `${rule} ${file ?? "-"}:${line} ${message}`);
