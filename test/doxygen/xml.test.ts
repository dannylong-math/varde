import { expect, it } from "vitest";
import { element, parseXml, textOf } from "./xml.ts";

it("keeps the order, and white space between elements", () => {
  const root = parseXml('<?xml version="1.0"?>\n<doc a="x &lt; 1">one <b>two</b> <i>three</i><b/> </doc>');
  expect(root).toEqual({
    tag: "doc",
    attributes: { a: "x < 1" },
    children: [
      "one ", { tag: "b", attributes: {}, children: ["two"] }, " ", { tag: "i", attributes: {}, children: ["three"] },
      { tag: "b", attributes: {}, children: [] }, " ",
    ],
  });
  expect(textOf(root)).toBe("one two three ");
  expect(element(root, "i")?.children).toEqual(["three"]);
});

it("decodes entities once, and does not turn text into numbers", () => {
  expect(textOf(parseXml("<a>&amp;lt; &quot;&apos;&gt; &#233;&#x3b1; 1.0</a>"))).toBe("&lt; \"'> éα 1.0");
  expect(() => parseXml("<a>&nbsp;</a>")).toThrow("Unknown XML entity &nbsp;");
});

it("has no limit on the number of entities", () => {
  expect(textOf(parseXml(`<a>${"&lt;".repeat(50_000)}</a>`))).toHaveLength(50_000);
});

it("rejects a file without elements", () => {
  expect(() => parseXml("")).toThrow("no root element");
});
