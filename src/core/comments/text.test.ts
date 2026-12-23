import { expect, it } from "vitest";
import { plainText } from "./text.ts";

it("leaves out the formatting of a text", () => {
  expect(plainText([
    { type: "anchor", id: "a" }, { type: "text", text: "One " }, { type: "strong", children: [{ type: "math", tex: "x" }] }, { type: "break" }, { type: "html", html: "<b>" },
    { type: "code", text: "c", ref: null }, { type: "unknown-command", text: "@d" }, { type: "image", url: "e.png", alt: "e", title: null }, { type: "citation", key: "f", number: null }, { type: "text", text: " " },
  ])).toBe("One x <b>c@de");
});
