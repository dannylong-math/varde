import { describe, expect, it } from "vitest";
import { describeEntry, type Entry, readBibliography, sortKeyOf } from "./bibtex.ts";
import type { Inline } from "./model.ts";

const fieldsOf = (text: string) => [...readBibliography(text)].map(([key, { type, fields }]) => [key, type, Object.fromEntries(fields)]);
const entryOf = (fields: string): Entry => readBibliography(`@article{k, ${fields}}`).get("k") as Entry;
/** As text: titles between `*`, formulas between `$`, and links with their address. */
const write = (inlines: Inline[]): string => inlines.map((inline) => {
  if (inline.type === "emphasis") return `*${write(inline.children)}*`;
  if (inline.type === "link") return `<${inline.url}|${write(inline.children)}>`;
  return inline.type === "math" ? `$${inline.tex}$` : (inline as { text: string }).text;
}).join("");
const said = (fields: string): string => write(describeEntry(entryOf(fields)));

describe("readBibliography", () => {
  it("reads entries", () => {
    expect(fieldsOf(`Text outside. @Article{ a:B-1 ,
      Author = {A {and} B}, title="The {"}quoted{"} one", year = 1999, month = jan,
      note = "a" # {b} # c
    }
    @book(b, title = {T},)`)).toEqual([
      ["a:B-1", "article", { author: "A {and} B", title: 'The {"}quoted{"} one', year: "1999", month: "January", note: "abc" }],
      ["b", "book", { title: "T" }],
    ]);
  });

  it("knows @string, and leaves out comments and preambles", () => {
    expect(fieldsOf('@string{ jcp = "J. Comp." } @comment{x} @preamble{"y"} @misc{a, journal = JCP}')).toEqual([["a", "misc", { journal: "J. Comp." }]]);
  });

  it("goes on after what it can't read", () => {
    expect(fieldsOf("me@example.org @misc{ , x} @misc{a, title = {never ends")).toEqual([["a", "misc", {}]]);
    expect(fieldsOf("@misc{a, title = , year = 1} @misc{b}")).toEqual([["a", "misc", {}], ["b", "misc", {}]]);
    expect(fieldsOf('@misc{a, title = {x \\} y}, note = "a\\"b"}')).toEqual([["a", "misc", { title: "x \\} y", note: 'a\\"b' }]]);
  });

  it("goes on with the next entry after a text without an end", () => {
    expect(fieldsOf('@misc{a, title = "never ends, year = 1}\n@misc{b, year = 2}')).toEqual([["a", "misc", {}], ["b", "misc", { year: "2" }]]);
    expect(fieldsOf("@misc{a, title = {never {ends, year = 1}\n@misc{b, year = 2}")).toEqual([["a", "misc", {}], ["b", "misc", { year: "2" }]]);
  });

  it("takes the first of two with the same key", () => {
    expect(fieldsOf("@misc{a, year = 1} @misc{a, year = 2}")).toEqual([["a", "misc", { year: "1" }]]);
  });
});

describe("describeEntry", () => {
  it.each([
    ["an article", "author={Kanschat, Guido and Bernd Rivi\\`ere and Others, A.}, title={On {Things}}, journal={J. Num.}, volume=3, number=2, pages={10--20}, year=2008",
      "Guido Kanschat, Bernd Rivière and A. Others. *On Things*. J. Num. 3(2), 10–20, 2008."],
    ["a book", "editor={Doe, Jr., John}, title={Why?}, publisher={P \\& Q}, year={2001}", "John Doe, Jr. *Why?* P & Q, 2001."],
    ["one author and others", "author={A. B. and others}, title={T}", "A. B. et al. *T*."],
    ["two authors", "author={X Y and {The A and B Group}}", "X Y and The A and B Group."],
    ["no place", "title={T}, volume=4, pages=7, year=2000", "*T*. 4, p. 7, 2000."],
    ["only a year", "year=2000", "2000."],
    ["nothing", "note={x}", ""],
    ["an empty title", "title={}, author={ }, journal={J}", "J."],
    ["a DOI", "title={T}, doi={10.1/a\\_b}, url={https://x.org}", "*T*. <https://doi.org/10.1/a_b|doi:10.1/a_b>"],
    ["a DOI with its address", "title={T}, doi={https://dx.doi.org/10.1/a}", "*T*. <https://doi.org/10.1/a|doi:10.1/a>"],
    ["an address", "title={T}, url={\\url{https://x.org/a\\%20b}}", "*T*. <https://x.org/a%20b|https://x.org/a%20b>"],
    ["an address that is none", "title={T}, url={javascript:alert(1)}", "*T*. javascript:alert(1)"],
    ["formulas", "title={The $hp$ {FEM} at \\$5}", "*The $hp$ FEM at $5*."],
    ["a formula at the end", "title={The $hp$}", "*The $hp$*."],
    ["accents", 'author={B{\\"u}rg, \\\'{E}va}, title={\\v{S}\\"{\\i} \\c c \\ss{} {\\O}re \\aa ngstr\\"om \\H{o}~x---y \\textbf{b} ``q\'\' \\LaTeX}', "Éva Bürg. *Šï ç ß Øre ångström ő x—y b “q” LaTeX*."],
    ["other fonts", "title={{\\it A b} {\\em c} {\\bf d} \\emph{e} \\sc f}", "*A b c d e f*."],
    ["spaces and places to break", "title={5\\,\\% a\\-b\\/ c\\ d}", "*5 % ab c d*."],
    ["commands that nobody knows", "title={\\foo x \\constructor}", "*foo x constructor*."],
  ])("describes %s", (_, fields, expected) => {
    expect(said(fields)).toBe(expected);
  });
});

it("sorts by surname, year and key", () => {
  const keys = ["author={\\'Eva Zorn}, year=2", "author={Van B, A and C D}", "editor={É, B}, year=1", "title={x}"].map((fields) => sortKeyOf(entryOf(fields)).split("\0"));
  expect(keys).toEqual([["zorn", "2", "k"], ["van b", "", "k"], ["e", "1", "k"], ["", "", "k"]]);
});
