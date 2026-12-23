import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { pictures } from "./pictures.ts";

let root = "";
let outside = "";
beforeAll(() => {
  outside = mkdtempSync(join(tmpdir(), "varde-outside-"));
  root = mkdtempSync(join(tmpdir(), "varde-pictures-"));
  for (const folder of ["one", "two", "more", "one/.hidden"]) mkdirSync(join(root, folder));
  for (const path of ["one/a.svg", "two/A.svg", "two/b.svg", "more/c.PNG", "one/.hidden/d.png"]) writeFileSync(join(root, path), '<svg width="3" height="4"/>');
  writeFileSync(join(outside, "secret.png"), "x");
  symlinkSync(join(outside, "secret.png"), join(root, "one/link.png"));
});
afterAll(() => {
  rmSync(root, { recursive: true });
  rmSync(outside, { recursive: true });
});

const start = (images: string[]) => {
  const looked: string[] = [];
  return { looked, ...pictures({ comments: { images, aliases: {}, dollars: false, bibliography: [], externalRefs: {} } }, root, (path) => looked.push(path)) };
};

it("finds files in the folders, and gives each a name of its own", () => {
  const { find, files, looked } = start(["one", "two"]);
  expect(find("a.svg")).toEqual({ asset: "a.svg", size: [3, 4] });
  expect(find("one/a.svg")).toEqual({ asset: "a.svg", size: [3, 4] });
  const other = find("two/A.svg") as { asset: string };
  // On some computers it is the same file.
  expect(other.asset).toMatch(/^A-[\da-f]{8}\.svg$/);
  expect(find("b.svg")).toEqual({ asset: "b.svg", size: [3, 4] });
  expect(files).toEqual({ "a.svg": join(root, "one/a.svg"), [other.asset]: join(root, "two/A.svg"), "b.svg": join(root, "two/b.svg") });
  expect(looked).toContain(join(root, "b.svg"));
});

it("makes names that need no other form in an address", () => {
  const { find, files } = start(["one"]);
  for (const name of ["ä b%20#1.svg", "ö b%20#1.svg"]) writeFileSync(join(root, "one", name), "<svg/>");
  expect(find("ä b%20#1.svg")).toEqual({ asset: "-b-20-1.svg", size: null });
  expect((find("ö b%20#1.svg") as { asset: string }).asset).toMatch(/^-b-20-1-[\da-f]{8}\.svg$/);
  expect(Object.keys(files)).toHaveLength(2);
});

it("says why there is none", () => {
  const { find, files } = start(["one"]);
  expect(find("none.png")).toBeNull();
  expect(find("none.png")).toBeNull();
  expect(find("more/c.PNG")).toMatchObject({ asset: "c.png" });
  expect(start(["more/../one"]).find("../more/c.PNG")).toMatchObject({ asset: "c.png" });
  expect(find("a.txt")).toEqual({ wrong: "browsers don't show such files" });
  expect(Object.keys(files)).toEqual(["c.png"]);
});

it("never shows what is hidden or outside", () => {
  const { find, files } = start(["one"]);
  expect(find(".hidden/d.png")).not.toHaveProperty("asset");
  expect(find(join(outside, "secret.png"))).not.toHaveProperty("asset");
  expect(find("link.png")).not.toHaveProperty("asset");
  expect(files).toEqual({});
});
