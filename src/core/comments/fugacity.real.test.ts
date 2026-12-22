import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { fugacity } from "../../../test/support/tools.ts";
import { type DocsEntry, parseComment } from "./parse.ts";
import { scanComments } from "./scan.ts";
import { parseUnit } from "./units.ts";

/** Counted in the headers by hand and with grep, not taken from the parser. */
const UNITS = [
  "-", "1/K", "1/K^2", "1/K^3", "1/K^4", "J m^3/(mol^2 K)", "J m^3/mol^2", "J/(mol K)", "J/(mol K^2)", "J/m^3", "J/mol", "K", "K^2",
  "Pa", "Pa m^3/(mol K)", "Pa m^3/mol", "Pa m^6/mol^2", "Pa/K", "Pa/K^2", "kg/mol", "m^2/(s^2 K)", "m^2/s^2", "m^3/mol", "m^5/(mol s^2)", "mol/m^3",
];

describe("Fugacity", () => {
  const include = join(fugacity(), "include");
  const headers = readdirSync(include, { recursive: true, encoding: "utf8" }).filter((name) => name.endsWith(".hpp")).sort();
  const files = [...headers.map((name) => join(include, name)), join(fugacity(), "docs/api-groups.dox")].map((path) => ({
    path,
    text: readFileSync(path, "utf8"),
  }));
  const parsed = files.flatMap(({ path, text }) =>
    scanComments(path, text)
      .filter((comment) => comment.kind === "doc")
      .map((comment) => parseComment(comment, { units: { enabled: true, extraSymbols: [] } })));
  const entries = parsed.flatMap((comment) => comment.entries).filter((entry): entry is DocsEntry => entry.type === "docs");

  it("is read without problems", () => {
    expect(parsed.flatMap(({ problems }) => problems)).toEqual([]);
    expect(entries.flatMap(({ unitProblem }) => unitProblem ?? [])).toEqual([]);
  });

  it("has as many commands as grep finds", () => {
    const all = files.map(({ text }) => text).join("\n");
    const count = (command: string) => all.match(new RegExp(String.raw`^\s*(?:///|\*).*\\${command}\b`, "gm"))?.length;
    const docs = entries.flatMap((entry) => entry.docs ?? []);
    expect(docs.flatMap(({ params }) => params)).toHaveLength(count("param") as number);
    expect(docs.flatMap(({ tparams }) => tparams)).toHaveLength(count("tparam") as number);
    expect(docs.filter(({ returns }) => returns)).toHaveLength(count("return") as number);
    expect(docs.flatMap(({ body }) => body).filter((block) => block.type === "note" && block.kind === "pre")).toHaveLength(count("pre") as number);
    expect(entries.flatMap(({ groups }) => groups)).toHaveLength(count("ingroup") as number);
    expect(entries.filter(({ target }) => target.kind === "group")).toHaveLength(3);
    // `measured` repeats the formulas of a brief.
    const written = (all.match(/\/\/\/.*/g) ?? []).join("\n").match(/\\f\$[^]*?\\f\$|\\f\[/g);
    const found = JSON.stringify(entries.map((entry) => ({ ...entry, measured: null }))).match(/"type":"math"/g);
    expect(found?.length).toBe(written?.length);
  });

  it("uses 25 different units", () => {
    const units = entries.flatMap(({ docs, measured }) => [
      measured?.unit, docs?.returns?.unit, ...(docs?.params.map(({ unit }) => unit) ?? []),
    ]);
    expect([...new Set(units.flatMap((unit) => unit?.source ?? []))].sort()).toEqual([...UNITS].sort());
  });

  it("has no other bracket that is read as a unit", () => {
    // Every bracket in the headers, code and ordinary comments included.
    const brackets = files.flatMap(({ text }) => Array.from(text.matchAll(/\[([^[\]]*)\]/g), (match) => match[1] as string));
    const read = new Set(brackets.filter((bracket) => parseUnit(bracket)));
    // The template argument `N` of code such as `std::array<double, N> x[N]` does not occur in a comment.
    read.delete("N");
    expect([...read].sort()).toEqual([...UNITS].sort());
  });
});
