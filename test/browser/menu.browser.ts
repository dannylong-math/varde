/** A long sidebar, of which each page has only what is open there: the site `test/menu`. */
import { readFileSync } from "node:fs";
import { expect, test as plain } from "@playwright/test";
import type { Page } from "@playwright/test";
import { MENU_SITE } from "../demo/sites.js";
import { accessibility, test } from "./support.ts";

const start = `http://localhost:${MENU_SITE.port}${MENU_SITE.base}`;
const PAGES = ["/", "/api/", "/api/topics/solids/", "/api/shapes/Polygon7/", "/api/tools/Pen3/", "/api/units/"];
const isMenu = (url: string): boolean => url.includes("/_menu/");

/** The whole list as HTML, but for what is open and where one is. */
const listOf = (page: Page): Promise<string> =>
  page.locator("varde-menu").evaluate((menu) => {
    const copy = menu.cloneNode(true) as Element;
    copy.querySelectorAll("script").forEach((one) => one.remove());
    copy.querySelectorAll("details").forEach((one) => one.removeAttribute("open"));
    copy.querySelectorAll("[aria-current]").forEach((one) => one.removeAttribute("aria-current"));
    return copy.innerHTML.replace(/>\s+/g, ">").replace(/\s+</g, "<").trim();
  });
const isWhole = (page: Page) => expect(page.locator("varde-menu [data-varde-group]")).toHaveCount(0);
const group = (page: Page, name: string) => page.locator(`varde-menu details:has(> summary :text-is("${name}"))`);

test("a long menu is the same on every page, as Starlight makes it", async ({ browser }) => {
  const lists = await Promise.all(PAGES.map(async (path) => {
    // Without what an earlier page has kept.
    const page = await browser.newPage();
    await page.goto(start + path);
    await isWhole(page);
    const list = await listOf(page);
    await page.close();
    return list;
  }));
  // Between them, these pages have every group from Starlight itself.
  expect(new Set(lists).size).toBe(1);
  expect(lists[0]?.match(/<a /g)?.length).toBeGreaterThan(140);
  expect([...(lists[0] ?? "").matchAll(/data-index="(\d+)"/g)].map((match) => Number(match[1]))).toEqual([...Array(12).keys()].slice(0, lists[0]?.match(/<details/g)?.length));
});

test("a long menu is in no page as a whole", () => {
  for (const path of PAGES) {
    const html = readFileSync(`test/menu/dist/plain${path}index.html`, "utf8");
    const nav = /<nav class="sidebar[^]*?<\/nav>/.exec(html)?.[0] ?? "";
    expect(nav.match(/<a /g)?.length, path).toBeLessThan(100);
  }
});

test("a long menu shows where one is and what is open, and is loaded once", async ({ page }) => {
  const requests: string[] = [];
  page.on("request", (request) => {
    if (isMenu(request.url())) requests.push(request.url());
  });
  await page.goto(`${start}/api/`);
  await group(page, "Units").locator("> summary").click();
  await expect(group(page, "Units").getByRole("link", { name: "Unit7", exact: true })).toBeVisible();
  await group(page, "Namespaces").locator("> summary").click();
  await group(page, "tools").locator("> summary").click();
  await group(page, "tools").locator("details > summary", { hasText: "Classes" }).click();
  await group(page, "tools").getByRole("link", { name: "Pen3", exact: true }).click();
  await expect(page.locator('nav.sidebar a[aria-current="page"]')).toHaveText("Pen3");
  await expect(page.locator('nav.sidebar a[aria-current="page"]')).toBeVisible();
  // Also those that this page has not opened itself.
  await expect(group(page, "Units").getByRole("link", { name: "Unit7", exact: true })).toBeVisible();
  await expect(group(page, "Shapes")).not.toHaveAttribute("open");
  expect(requests).toHaveLength(1);
});

test("a long menu is there before the first picture of the next page, and where one had scrolled to", async ({ page }) => {
  await page.goto(`${start}/api/`);
  await isWhole(page);
  await group(page, "Units").locator("> summary").click();
  const scroller = page.locator("#starlight__sidebar");
  await scroller.evaluate((element) => void (element.scrollTop = 420));
  await page.addInitScript(() => {
    document.addEventListener("DOMContentLoaded", () => {
      Object.assign(window, { early: { missing: document.querySelectorAll("varde-menu [data-varde-group]").length, top: document.querySelector("#starlight__sidebar")?.scrollTop } });
    });
  });
  await page.goto(`${start}/`);
  const { missing, top } = await page.evaluate(() => (window as unknown as { early: { missing: number; top: number } }).early);
  expect(missing).toBe(0);
  // The browser moves it a little when the font arrives, to keep what is there in its place.
  expect(Math.abs(top - 420)).toBeLessThanOrEqual(2);
});

test("a long menu is whole after a click with Astro's router too", async ({ page }) => {
  await page.goto(`http://localhost:${MENU_SITE.routerPort}${MENU_SITE.base}/api/`);
  await isWhole(page);
  const links = await page.locator("varde-menu a").count();
  await page.evaluate(() => void Object.assign(window, { isSame: true }));
  await group(page, "Units").locator("> summary").click();
  await group(page, "Units").getByRole("link", { name: "Unit7", exact: true }).click();
  await expect(page.locator("h1")).toHaveText(/Unit7/);
  await isWhole(page);
  await expect(page.locator("varde-menu a")).toHaveCount(links);
  // Else the browser has loaded the page itself.
  expect(await page.evaluate(() => "isSame" in window)).toBe(true);
});

test("a long menu has no accessibility problems", async ({ page }) => {
  await page.goto(`${start}/api/`);
  await isWhole(page);
  await group(page, "Units").locator("> summary").click();
  expect(await accessibility(page)).toEqual([]);
});

test("a long menu works on a phone and with the keyboard", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${start}/api/`);
  await page.getByRole("button", { name: "Menu" }).click();
  await group(page, "Units").locator("> summary").focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  await expect(group(page, "Units").getByRole("link", { name: "Overview" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(group(page, "Units").getByRole("link", { name: "Unit1", exact: true })).toBeFocused();
});

test("a long menu keeps the focus when the rest arrives", async ({ page }) => {
  let arrive = (): void => undefined;
  const wait = new Promise<void>((resolve) => void (arrive = resolve));
  await page.route(isMenuUrl, async (route) => {
    await wait;
    await route.continue();
  });
  await page.goto(`${start}/api/`);
  await group(page, "Namespaces").locator("> summary").click();
  await page.keyboard.press("Tab");
  await expect(group(page, "Namespaces").getByRole("link")).toHaveText(["Overview"]);
  await expect(group(page, "Namespaces").getByRole("link")).toBeFocused();
  arrive();
  await isWhole(page);
  expect(await page.evaluate(() => document.activeElement?.closest("details")?.querySelector("summary")?.textContent.trim())).toBe("shapes");
});

for (const [name, javaScriptEnabled] of [["when the rest does not arrive", true], ["without JavaScript", false]] as const) {
  plain.describe(name, () => {
    plain.use({ javaScriptEnabled });
    plain("a long menu has a link in each closed group to a page that lists the same", async ({ page }) => {
      await page.route(isMenuUrl, (route) => route.abort());
      await page.goto(`${start}/api/`);
      await group(page, "Units").locator("> summary").click();
      await group(page, "Namespaces").locator("> summary").click();
      await expect(group(page, "Namespaces").getByRole("link")).toHaveAttribute("href", `${MENU_SITE.base}/api/`);
      await group(page, "Units").getByRole("link", { name: "Overview" }).click();
      await expect(page).toHaveURL(`${start}/api/topics/units/`);
      await expect(page.locator("main").getByRole("link", { name: "Unit7", exact: true })).toBeVisible();
    });
  });
}

function isMenuUrl(url: URL): boolean {
  return isMenu(url.href);
}
