import { expect, it } from "vitest";
import { SourceText } from "./source.ts";

const read = (text: string, skipped: { startLine: number; endLine: number }[] = []): SourceText =>
  new SourceText({ path: "a.hpp", text, include: null, skipped, noise: [] });

it("leaves skipped code out, also at the end of the file", () => {
  const source = read("int a;\n#if 0\n/// B.\nint b;", [{ startLine: 3, endLine: 4 }]);
  expect(source.code.trim()).toBe("int a;");
  expect(source.code).toHaveLength(source.text.length);
  expect(source.comments).toEqual([]);
  expect(source.skipped.map(({ comments }) => comments.length)).toEqual([1]);
});

it("finds a name, but not inside another one, and prefers one after a command", () => {
  const text = "/// size of siz, siz @ref siz";
  const source = read(text);
  const range = { file: "a.hpp", start: 0, end: text.length, line: 1, column: 1, endLine: 1 };
  expect(source.find(range, "siz").column).toBe(13);
  expect(source.find(range, "siz", /@ref/).column).toBe(27);
  expect(source.find(range, "none").column).toBe(1);
  expect(source.find(range, "").column).toBe(1);
});
