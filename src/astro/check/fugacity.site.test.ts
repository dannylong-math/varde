// Fugacity's pages, compared with the text of its headers. Unlike the check after a build, this uses nothing that
// varde has made out of the headers.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, expect, it } from "vitest";
import { fugacityOptions } from "../../../test/support/fugacity.ts";
import { renderAll } from "../../../test/support/render.ts";
import { fugacity } from "../../../test/support/tools.ts";
import type { Model } from "../../core/model.ts";
import { readAll } from "../loader.ts";
import { createUrls } from "../urls.ts";
import { checkOutput } from "./check.ts";
import { scanHtml } from "./html.ts";
import type { Scan } from "./html.ts";

let model: Model;
let html: Map<string, string>;
let scans: Scan[];
beforeAll(async () => {
  ({ model } = readAll(fugacityOptions({ include: { undocumented: false, private: false } }), fugacity()));
  html = await renderAll(model);
  scans = [...html.values()].map(scanHtml);
});

it("passes the check of finished pages", () => {
  const problems = checkOutput({ model, base: "/", urls: createUrls("/", "/api"), html, files: html.keys(), fragments: null });
  expect(problems).toEqual([]);
});

interface Comment {
  place: string;
  text: string;
}

/** Neighbouring lines that start with `///`. */
function commentsOf(path: string): Comment[] {
  const comments: Comment[] = [];
  let last = -2;
  for (const [at, line] of readFileSync(join(fugacity(), path), "utf8").split("\n").entries()) {
    const text = /^\s*\/\/\/ ?(.*)$/.exec(line)?.[1] ?? /\/\/\/< ?(.*)$/.exec(line)?.[1];
    if (text === undefined) continue;
    const comment = comments.at(-1);
    if (comment && last === at - 1 && !line.includes("///<")) comment.text += `\n${text}`;
    else comments.push({ place: `${path.replace(/^.*\//, "")}:${at + 1}`, text });
    last = at;
  }
  return comments;
}

const FORMULA = /\\f\$([^]*?)\\f\$|\\f\[([^]*?)\\f\]/g;
const wordsOf = (text: string) => new Set(text.match(/[A-Za-z_]\w+/g) ?? []);
/** Formulas, units and commands look different on the page. */
const plain = (text: string) =>
  text.replace(FORMULA, " ").replace(/\[[^\]\n]*\](?=\s*$)/gm, " ").replace(/^\s*(```|~~~).*$/gm, " ").replace(/[@\\]((ingroup|anchor) \S+|code\{\S*\}|[a-z]+)/g, " ");

it("shows every word of the comments, and declares what it leaves out", () => {
  const pages = scans.map(({ content }) => wordsOf(content));
  const comments = Object.keys(model.files).filter((path) => path.endsWith(".hpp")).flatMap(commentsOf);
  const lost = comments.filter(({ text }) => {
    const words = [...wordsOf(plain(text))];
    return !pages.some((page) => words.every((word) => page.has(word)));
  });
  expect(comments.length).toBe(169);
  // The first is about the file, but without `@file` it belongs to `enzyme_dup`, which is in no documented namespace.
  // The second has nothing after it. Both are reported.
  expect(lost.map(({ place, text }) => `${place} ${text.trim().split("\n")[0]}`)).toMatchInlineSnapshot(`
    [
      "core_calculations.hpp:2 File \`core_calculations.hpp\`.",
      "fugacity.hpp:3 Include the complete public API.",
    ]
  `);
});

it("shows every formula of the comments", () => {
  const compact = (tex: string) => tex.replace(/\s+/g, "");
  const shown = new Set(scans.flatMap(({ formulas }) => formulas.map(compact)));
  const written = Object.keys(model.files).filter((path) => path.endsWith(".hpp")).flatMap(commentsOf)
    .flatMap(({ place, text }) => [...text.replace(/^\s*```[^]*?```/gm, "").matchAll(FORMULA)].map((match) => ({ place, tex: match.slice(1).join("") })));
  expect(written.length).toBeGreaterThan(100);
  // The comment of `enzyme_dup` again.
  expect(written.filter(({ tex }) => !shown.has(compact(tex))).map(({ place, tex }) => `${place} ${tex}`)).toMatchInlineSnapshot(`
    [
      "core_calculations.hpp:2 \\alpha = a/(RT)",
      "core_calculations.hpp:2 1/T",
      "core_calculations.hpp:2 \\rho_i",
      "core_calculations.hpp:2 1/T",
    ]
  `);
});
