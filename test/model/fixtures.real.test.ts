/** Builds the models of the fixtures and compares them with `model.txt`, which people write by reading the headers. */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { readProgram } from "../../src/clang/read.ts";
import { buildModel } from "../../src/core/build/build.ts";
import type { Model } from "../../src/core/model.ts";
import { parseOptions } from "../../src/core/options.ts";
import { compactModel } from "../support/compact-model.ts";

const FIXTURES = fileURLToPath(new URL("../fixtures/", import.meta.url));
const read = (name: string, file: string): string => readFileSync(`${FIXTURES}${name}/${file}`, "utf8");

function build(name: string): Model {
  const own = existsSync(`${FIXTURES}${name}/options.json`) ? (JSON.parse(read(name, "options.json")) as Record<string, unknown>) : {};
  const options = parseOptions({ headers: ["*.hpp"], namespaces: ["f"], compile: { includes: ["."] }, ...own });
  return buildModel(readProgram(options, `${FIXTURES}${name}`), options);
}

describe("fixtures", () => {
  it.each(readdirSync(FIXTURES).filter((name) => existsSync(`${FIXTURES}${name}/model.txt`)))("builds the model of %s", (name) => {
    const model = build(name);
    expect(compactModel(model)).toBe(read(name, "model.txt").trimEnd());
    // Plain JSON, and the same every time.
    expect(JSON.parse(JSON.stringify(model))).toEqual(model);
    expect(build(name)).toEqual(model);
  });

  it.each(readdirSync(FIXTURES))("finds no broken invariant in %s", (name) => {
    expect(build(name).problems.filter(({ rule }) => rule === "invariant")).toEqual([]);
  });
});
