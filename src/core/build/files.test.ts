import { describe, expect, it } from "vitest";
import { docs, model, symbol } from "../../../test/doxygen/hand-written.ts";
import { readBibliography } from "../bibtex.ts";
import type { Block, Image, Inline, Model } from "../model.ts";
import { type Files, fillFiles } from "./files.ts";

const cite = (key: string): Inline => ({ type: "citation", key, number: null });
const image = (url: string): Image => ({ type: "image", url, alt: "", title: null, isFile: true });
const p = (...children: Inline[]): Block => ({ type: "paragraph", children });
const picture: Files["picture"] = (file) => ({ "a.png": { asset: "a.png", size: [3, 4] as [number, number] }, "b.svg": { asset: "b.svg", size: null }, "c.png": { outside: "docs/more" }, "d.txt": { wrong: "it is a text" } })[file] ?? null;
const bibliography = readBibliography("@misc{z, author={A Zed}, year=1} @misc{b, author={A Bee}, year=2} @misc{c, author={C Dee}} @misc{unused}");

const text = "/// See @cite none, and\n/// @image html c.png\n/// @image{inline} html \"d.txt\"\n/// @image html e.png";
const range = { file: "a.hpp", start: 0, end: text.length, line: 1, column: 1, endLine: 4 };
const withDocs = (...body: Block[]) => model([symbol({ kind: "concept", name: "C", docs: { ...docs({ body }), range }, requirements: [{ tokens: [], docs: null }] }), symbol({ kind: "function", name: "f", docs: docs({}) })]);

describe("fillFiles", () => {
  it("leaves a model without any of them as it is", () => {
    const same = withDocs(p({ type: "image", url: "https://x.org/a.png", alt: "", title: null }));
    expect(fillFiles(same, { picture, bibliography }, new Map())).toBe(same);
  });

  it("numbers citations by the order of the list, which has only what is used", () => {
    const filled = fillFiles(withDocs({ type: "table", align: [], header: [], rows: [], caption: [cite("c")] }, p(cite("z"), cite("b"), cite("z"))), { picture, bibliography }, new Map());
    expect(filled.symbols["C"]?.docs?.body).toEqual([
      { type: "table", align: [], header: [], rows: [], caption: [{ ...cite("c"), number: 2 }] },
      p({ ...cite("z"), number: 3 } as Inline, { ...cite("b"), number: 1 } as Inline, { ...cite("z"), number: 3 } as Inline),
    ]);
    expect(filled.references?.map(({ key, number }) => [key, number])).toEqual([["b", 1], ["c", 2], ["z", 3]]);
    expect(filled.problems).toEqual([]);
  });

  it("looks at the main page and at using declarations too", () => {
    const own = { ...docs({ body: [p(cite("b"), cite("none"))] }), range };
    const base = model([{ ...symbol({ kind: "class", name: "C", docs: null }), usings: [{ name: "f", docs: own }] } as unknown as Model["symbols"][string]]);
    const filled = fillFiles({ ...base, mainPage: { title: "M", docs: { ...own, body: [p(cite("z"), image("b.svg"))] } } }, { picture, bibliography }, new Map([["a.hpp", text]]));
    expect(filled.mainPage?.docs?.body).toEqual([p({ ...cite("z"), number: 2 } as Inline, { ...image("b.svg"), asset: "b.svg" })]);
    expect(filled.symbols["C"]?.usings?.[0]?.docs?.body).toEqual([p({ ...cite("b"), number: 1 } as Inline, cite("none"))]);
    expect(filled.problems.map(({ message }) => message)).toEqual(["The bibliography has no entry none"]);
  });

  it("finds pictures", () => {
    const remote: Inline = { type: "image", url: "https://x.org/a.png", alt: "", title: null };
    const filled = fillFiles(withDocs({ type: "figure", children: [image("a.png")], caption: null }, p(image("b.svg"), remote)), { picture, bibliography }, new Map());
    expect(filled.symbols["C"]?.docs?.body).toEqual([
      { type: "figure", children: [{ ...image("a.png"), asset: "a.png", size: [3, 4] }], caption: null }, p({ ...image("b.svg"), asset: "b.svg" }, remote),
    ]);
    expect(filled.references).toBeUndefined();
  });

  it("reports what is missing, where the command stands", () => {
    const { problems } = fillFiles(withDocs(p(cite("none"), image("c.png"), image("d.txt"), image("e.png"))), { picture, bibliography }, new Map([["a.hpp", text]]));
    expect(problems.map(({ rule, line, column, message, suggestion }) => [rule, line, column, message, suggestion])).toEqual([
      ["unresolved-link", 1, 9, "The bibliography has no entry none", "Correct the key, or add the entry"],
      ["missing-image", 2, 5, "The picture c.png exists, but its folder is not among `comments.images`", 'Add "docs/more" to the option `comments.images`'],
      ["missing-image", 3, 5, "d.txt can't be shown: it is a text", "Use a PNG, JPEG, GIF, WebP, AVIF or SVG file"],
      ["missing-image", 4, 5, "There is no picture e.png", "Correct the name, or add its folder to `comments.images`"],
    ]);
  });

  it("asks for the bibliography if there is none", () => {
    const { problems } = fillFiles(withDocs(p(cite("z"))), { picture, bibliography: null }, new Map());
    expect(problems).toMatchObject([{ message: "The bibliography has no entry z", suggestion: "Name the BibTeX file in the option `comments.bibliography`", line: 1, column: 1 }]);
  });
});
