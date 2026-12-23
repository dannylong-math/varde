import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { optionsSchema, parseOptions } from "../src/core/options.ts";

// `scripts/test-package.js` builds the example of the README. This is about its table of options.
const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");
const rows = new Map([...readme.split("\n## Options\n")[1]?.split("\n## ")[0]?.matchAll(/^\| (`[^|]+`) \| ([^|]+) \| ([^\n]+) \|$/gm) ?? []]
  .flatMap(([, names = "", value = "", meaning = ""]) => names.split(", ").map((name) => [name.replaceAll("`", ""), { value: value.trim(), meaning }] as const)));
const options = parseOptions({ headers: ["a.hpp"], namespaces: ["a"] }) as unknown as Record<string, unknown>;

/** Of a preset, or as deep as the table goes. */
const GROUPS = ["compile", "include", "families", "units", "math", "comments", "lint", "theme"];

it("has every option in its table, and nothing else", () => {
  const names = Object.keys(optionsSchema.shape).flatMap((name) => (GROUPS.includes(name) ? [] : [name]));
  const shape = (name: string) => (optionsSchema.shape as unknown as Record<string, { unwrap: () => { shape: Record<string, unknown> } }>)[name]?.unwrap().shape ?? {};
  const inner = GROUPS.flatMap((name) => Object.keys(shape(name)).map((key) => `${name}.${key}`)).flatMap((name) => (name === "theme.colors" ? ["theme.colors.light", "theme.colors.dark"] : [name]));
  expect([...rows.keys()].sort()).toEqual([...names, ...inner].sort());
});

it("says what each default is", () => {
  const wrong = [...rows].filter(([name, { value }]) => {
    if (name === "headers" || name === "namespaces") return value !== "required";
    const found = name.split(".").reduce<unknown>((all, key) => (all as Record<string, unknown> | undefined)?.[key], options);
    // What depends on the preset or on the computer is explained in words.
    if (found === undefined || name.startsWith("theme.colors") || name === "theme.fonts") return value.startsWith("`[") || value === "`true`" || value === "`false`";
    return value.replaceAll(" ", "") !== `\`${JSON.stringify(found)}\``;
  });
  expect(wrong).toEqual([]);
});

it("runs varde so that npx leaves its options alone", () => {
  expect(readme).not.toMatch(/npx --no (?!-- )/);
});
