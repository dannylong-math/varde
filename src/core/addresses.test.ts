import { expect, it } from "vitest";
import { createUrls } from "../astro/urls.ts";
import { isAllowedAddress } from "./addresses.ts";

it("allows the same addresses as the site", () => {
  const urls = createUrls("/", "/api");
  const allowed = ["https://a.b", "HTTP://a.b", "mailto:a@b.c", "/a", "../b", "#c", "a/b:c", "//a.b"];
  const refused = ["javascript:x", " java\nscript:x", "JavaScript:x", "data:text/html,x", "vbscript:x", "file:///a"];
  expect([...allowed, ...refused].map(isAllowedAddress)).toEqual([...allowed.map(() => true), ...refused.map(() => false)]);
  expect([...allowed, ...refused].map((url) => urls.written(url) !== null)).toEqual([...allowed, ...refused].map(isAllowedAddress));
});
