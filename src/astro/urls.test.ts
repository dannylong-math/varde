import { describe, expect, it } from "vitest";
import { createUrls } from "./urls.ts";

describe.each([
  ["at the root", "/", ""],
  ["in a subfolder", "/fugacity", "/fugacity"],
  ["in a subfolder with a slash at the end", "/fugacity/", "/fugacity"],
  ["in nested folders", "/docs/v 1", "/docs/v%201"],
])("a site %s", (_, base, start) => {
  const urls = createUrls(base, "/api");

  it("links to pages and anchors", () => {
    expect(urls.page("fugacity/PengRobinson")).toBe(`${start}/api/fugacity/PengRobinson/`);
    expect(urls.page("fugacity/pressure", "calc_pressure-1a2b")).toBe(`${start}/api/fugacity/pressure/#calc_pressure-1a2b`);
    expect(urls.page("")).toBe(`${start}/api/`);
    expect(urls.page("a/b#c", "x y")).toBe(`${start}/api/a/b%23c/#x%20y`);
  });

  it("links to pictures", () => {
    expect(urls.image("a b.png")).toBe(`${start}/api/_images/a%20b.png`);
    expect(createUrls(base, "/").image("a.png")).toBe(`${start}/_images/a.png`);
    expect(urls.menu("1f")).toBe(`${start}/api/_menu/1f.json`);
  });

  it("adds the base to addresses that people wrote", () => {
    expect(urls.written("/guides/start/")).toBe(`${start}/guides/start/`);
    for (const url of ["https://example.org/a", "mailto:a@example.org", "#top", "../b/", "//example.org/a"]) {
      expect(urls.written(url)).toBe(url);
    }
  });

  it("refuses addresses that run code", () => {
    for (const url of ["javascript:alert(1)", " java\nscript:alert(1)", "JavaScript:alert(1)", "data:text/html,x", "vbscript:x"]) {
      expect(urls.written(url)).toBeNull();
    }
  });
});

it("ends addresses as the site does", () => {
  expect(createUrls("/docs", "/api", ".html").page("a/b", "c")).toBe("/docs/api/a/b.html#c");
  expect(createUrls("/", "/api", "").page("")).toBe("/api");
});

it("works with a longer route", () => {
  expect(createUrls("/", "/reference/cpp").page("a")).toBe("/reference/cpp/a/");
});

it("leaves an address that is not valid as it is, also when it has to be relative to a page", () => {
  const urls = createUrls("/", "/api");
  for (const url of ["http://localhost:PORT/", "https://", "\\\\[bad"]) {
    expect(urls.written(url)).toBe(url);
    expect(urls.written(url, "/api/lib/")).toBe(url);
  }
});
